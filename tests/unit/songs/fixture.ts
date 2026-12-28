// Kleine MusicXML-Bausteine für die Tests
export const note = (step: string, octave: number, duration: number, o: { alter?: number; staff?: number; voice?: number; chord?: boolean; tie?: string } = {}) =>
  `<note>${o.chord ? "<chord/>" : ""}<pitch><step>${step}</step>${o.alter ? `<alter>${o.alter}</alter>` : ""}<octave>${octave}</octave></pitch><duration>${duration}</duration>${(o.tie ?? "")
    .split(" ")
    .filter(Boolean)
    .map((t) => `<tie type="${t}"/>`)
    .join("")}<voice>${o.voice ?? 1}</voice><type>quarter</type><staff>${o.staff ?? 1}</staff></note>`;
export const rest = (duration: number, staff = 1, voice = 1) =>
  `<note><rest/><duration>${duration}</duration><voice>${voice}</voice><staff>${staff}</staff></note>`;
export const backup = (d: number) => `<backup><duration>${d}</duration></backup>`;
export const attrs = (o: { divisions?: number; time?: [number, number]; fifths?: number } = {}) =>
  `<attributes><divisions>${o.divisions ?? 1}</divisions><key><fifths>${o.fifths ?? 0}</fifths></key><time><beats>${o.time?.[0] ?? 4}</beats><beat-type>${o.time?.[1] ?? 4}</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`;
export const doc = (measures: string[], part = "P1") =>
  `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="${part}"><part-name>Klavier</part-name></score-part></part-list><part id="${part}">${measures
    .map((m, i) => (m.startsWith("<measure") ? m : `<measure number="${i + 1}">${m}</measure>`))
    .join("")}</part></score-partwise>`;
/** Voller 4/4-Takt: rechts vier Viertel, links eine Ganze */
export const bar = (step = "C", extra = "") =>
  extra + note(step, 5, 1).repeat(4) + backup(4) + note(step, 3, 4, { staff: 2, voice: 5 });
