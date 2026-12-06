import postgres from "postgres";
import { decryptWithKey, encryptWithKey } from "../../src/lib/crypto";

export interface RotationReport {
  columns: string[];
  scanned: number;
  rotated: number;
  alreadyCurrent: number;
  unreadable: { column: string; row: string }[];
  dryRun: boolean;
}

class DryRunRollback extends Error {}

/**
 * Re-encrypts every encrypted column (`*_enc` in hub and hub_auth) so it uses the current key.
 * Values already on the current key are left alone, so the run is safe to repeat. Everything happens
 * in one transaction with the tables locked against writes. If any value can't be read with either
 * key, nothing is changed (unless onUnreadable is "skip").
 */
export async function rotateFieldKey(opts: {
  adminUrl: string;
  currentKey: Buffer;
  previousKey: Buffer;
  onUnreadable?: "abort" | "skip";
  dryRun?: boolean;
}): Promise<RotationReport> {
  const sql = postgres(opts.adminUrl, { max: 1, onnotice: () => {} });
  const report: RotationReport = { columns: [], scanned: 0, rotated: 0, alreadyCurrent: 0, unreadable: [], dryRun: !!opts.dryRun };
  try {
    await sql.begin(async (tx) => {
      const cols = await tx<{ table_schema: string; table_name: string; column_name: string }[]>`
        select c.table_schema, c.table_name, c.column_name
        from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema in ('hub', 'hub_auth') and t.table_type = 'BASE TABLE' and c.data_type = 'text' and c.column_name like '%\\_enc' escape '\\'
        order by 1, 2, 3`;
      const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
      for (const { table_schema, table_name, column_name } of cols) {
        const table = `${q(table_schema)}.${q(table_name)}`;
        report.columns.push(`${table_schema}.${table_name}.${column_name}`);
        const pk = (await tx.unsafe<{ attname: string }[]>(
          `select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
           where i.indrelid = $1::regclass and i.indisprimary order by a.attnum`, [table])).map((r) => r.attname);
        if (pk.length === 0) throw new Error(`${table} has no primary key; can't rotate ${column_name} safely.`);
        await tx.unsafe(`lock table ${table} in exclusive mode`);
        const rows = await tx.unsafe<Record<string, string>[]>(
          `select ${pk.map((c, i) => `${q(c)}::text as k${i}`).join(", ")}, ${q(column_name)} as v from ${table} where ${q(column_name)} is not null`);
        for (const row of rows) {
          report.scanned++;
          const value = row.v!;
          if (decryptWithKey(opts.currentKey, value) !== null) { report.alreadyCurrent++; continue; }
          const plaintext = decryptWithKey(opts.previousKey, value);
          const keyValues = pk.map((_, i) => row[`k${i}`]!);
          if (plaintext === null) { report.unreadable.push({ column: `${table_schema}.${table_name}.${column_name}`, row: keyValues.join(",") }); continue; }
          await tx.unsafe(
            `update ${table} set ${q(column_name)} = $1 where ${pk.map((c, i) => `${q(c)}::text = $${i + 2}`).join(" and ")}`,
            [encryptWithKey(opts.currentKey, plaintext), ...keyValues]);
          report.rotated++;
        }
      }
      if (report.unreadable.length && (opts.onUnreadable ?? "abort") === "abort") {
        throw new Error(`${report.unreadable.length} encrypted value(s) can't be read with either key; nothing was changed. First: ${report.unreadable[0]!.column} row ${report.unreadable[0]!.row}`);
      }
      if (opts.dryRun) throw new DryRunRollback();
    });
  } catch (err) {
    if (!(err instanceof DryRunRollback)) throw err;
  } finally {
    await sql.end();
  }
  return report;
}
