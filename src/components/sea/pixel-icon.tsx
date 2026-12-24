/**
 * Small pixel pictures drawn from letters: each letter is one square's colour, a dot is empty. They
 * stand beside words that say the same thing, so they are hidden from screen readers.
 */
const COLOURS: Record<string, string> = {
  w: "#f4f7e8", // cream
  n: "#4f7aa6", // blue-grey lines
  g: "#7ee08a", // leaf
  s: "#ffd166", // sun
  c: "#ff6f91", // coral
  b: "#9fd8f5", // sky
  d: "#081427", // deep navy
};

const PICTURES = {
  form: ["...cccccc...", ".wwwccccwww.", ".wwwwwwwwww.", ".wnnnnnnwww.", ".wwwwwwwwww.", ".wnnnnnnnnw.", ".wwwwwwwwww.", ".wnnnnnwwww.", ".wwwwwwwwww.", ".wgggwwwwww.", ".wgggwwwwww.", ".wwwwwwwwww."],
  calendar: ["..s......s..", "..s......s..", ".cccccccccc.", ".cccccccccc.", ".wwwwwwwwww.", ".wnnwnnwnnw.", ".wwwwwwwwww.", ".wnnwggwnnw.", ".wwwwggwwww.", ".wnnwnnwwww.", ".wwwwwwwwww.", "............"],
  talk: [".wwwwwwww...", ".wwwwwwww...", ".wnwwnwnw...", ".wwwwwwww...", ".wwwwwwww...", "..ww........", "..w.gggggggg", "....gggggggg", "....gdggdgdg", "....gggggggg", ".........gg.", "..........g."],
  mail: ["............", "wwwwwwwwwwww", "nwwwwwwwwwwn", "wnwwwwwwwwnw", "wwnwwwwwwnww", "wwwnwwwwnwww", "wwwwnccnwwww", "wwwwwccwwwww", "wwwwwwwwwwww", "wwwwwwwwwwww", "............", "............"],
  code: ["nnnnnnnnnnnn", "ncnsngnnnnnn", "nnnnnnnnnnnn", "dddddddddddd", "dddgddsdgddd", "ddgdddsddgdd", "dgdddsddddgd", "ddgddsdddgdd", "dddgsdddgddd", "dddddddddddd", "dddddddddddd", "............"],
  maths: ["............", ".ssssssssss.", ".ssssssssss.", "s..ss..ss...", "...ss..ss...", "...ss..ss...", "...ss..ss...", "...ss..ss...", "..ss...ss..s", "..ss...ssss.", ".ss.....ss..", "............"],
  megaphone: ["..........c.", "........ccc.", "......ccccc.", "..wwcccccccs", "..wwccccccc.", "..wwcccccccs", "..wwccccccc.", "......ccccc.", "...bb...ccc.", "...bb.....c.", "...bb.......", "............"],
  flask: ["....wwww....", ".....ww.....", "....w..w....", "....w..w....", "....w..w....", "...wggggw...", "...wgsggw...", "..wggggggw..", "..wggggsgw..", ".wggsgggggw.", ".wggggggggw.", ".wwwwwwwwww."],
  book: ["............", "wwwww..wwwww", "wwwwwbbwwwww", "wnnnwbbwnnnw", "wwwwwbbwwwww", "wnnnwbbwnnnw", "wwwwwbbwwwww", "wnnnwbbwnnnw", "wwwwwbbwwwww", "cccccbbccccc", "............", "............"],
  robot: [".....ss.....", ".....nn.....", "..bbbbbbbb..", "..bddbbddb..", "n.bdgbbgdb.n", "n.bbbbbbbb.n", "..bdwdwdwb..", "..bbbbbbbb..", ".....nn.....", "..bbbbbbbb..", ".nbbsbbcbbn.", "..bbbbbbbb.."],
  clover: ["..ggg.ggg...", ".ggggggggg..", ".ggggggggg..", "..ggggggg...", "...ggggg....", "..ggggggg...", ".ggggggggg..", ".gggg.gggg..", "..gg.n.gg...", ".....n......", "....nn......", "...nn......."],
  check: ["............", "..........w.", ".........ww.", "........www.", ".w.....www..", ".ww...www...", ".www.www....", "..wwwww.....", "...www......", "....w.......", "............", "............"],
} as const;

export type PixelPicture = keyof typeof PICTURES;

/** Runs of the same colour become one rectangle, so a picture is a few dozen shapes at most. */
function runs(rows: readonly string[]) {
  const out: { x: number; y: number; w: number; c: string }[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const c = row[x]!;
      let w = 1;
      while (row[x + w] === c) w++;
      if (c !== ".") out.push({ x, y, w, c });
      x += w;
    }
  });
  return out;
}

/** `plain` draws the whole picture in the text colour around it. */
export function PixelIcon({ name, className = "step-icon", plain = false }: { name: PixelPicture; className?: string; plain?: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className={`px ${className}`} aria-hidden="true" focusable="false">
      {runs(PICTURES[name]).map((r) => <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={r.w} height="1" fill={plain ? "currentColor" : COLOURS[r.c]} />)}
    </svg>
  );
}

/** A picture for a department, chosen from its name (departments are the team's own data, so there is always a fallback). */
export function departmentPicture(name: string): PixelPicture {
  const n = name.toLowerCase();
  if (/robot|engineer|hardware|build/.test(n)) return "robot";
  if (/cod(e|ing)|comput|program|software|web|tech/.test(n)) return "code";
  if (/math/.test(n)) return "maths";
  if (/outreach|market|media|communicat|public|social|event/.test(n)) return "megaphone";
  if (/scien|chem|bio|physic|lab|research/.test(n)) return "flask";
  if (/tutor|teach|curricul|educat|mentor/.test(n)) return "book";
  return "clover";
}
