/**
 * The request's reference (S2S-####) dropping in letter by letter as tiles that fall, bounce lower
 * each time and settle (physics part 3, #26; the bounce curve in globals.css, still with reduced
 * motion). The tiles are plain inline text, so it reads and copies as the reference.
 */
export function ReferenceTiles({ value }: { value: string }) {
  return (
    <strong className="ref-tiles">
      {[...value].map((c, i) => <span key={i} className="ref-tile">{c}</span>)}
    </strong>
  );
}
