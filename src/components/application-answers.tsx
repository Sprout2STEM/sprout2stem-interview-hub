import { answerText } from "@/lib/staff/applicants";

/** An application's answers, grouped into the questions everyone answers and each department's section. */
export function ApplicationAnswers({ answers }: { answers: { label: string; value: unknown; department: string | null }[] }) {
  const groups: { title: string; rows: typeof answers }[] = [];
  for (const a of answers) {
    const title = a.department ? `${a.department} questions` : "General questions";
    let g = groups.find((x) => x.title === title);
    if (!g) groups.push((g = { title, rows: [] }));
    g.rows.push(a);
  }
  if (groups.length === 0) return <p className="text-ink-3">No answers yet.</p>;
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.title}>
          <h3 className="text-sm font-semibold uppercase tracking-wide text-leaf-dark">{g.title}</h3>
          <dl className="mt-2 space-y-4">
            {g.rows.map((a, i) => (
              <div key={i}>
                <dt className="font-semibold">{a.label}</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words text-ink-2">{answerText(a.value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
