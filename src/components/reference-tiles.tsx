/** The request's reference (S2S-####) as a row of tiles. Plain inline text, so it reads and copies as the reference. */
export function ReferenceTiles({ value }: { value: string }) {
  return (
    <strong className="ref-tiles">
      {[...value].map((c, i) => <span key={i} className="ref-tile">{c}</span>)}
    </strong>
  );
}
