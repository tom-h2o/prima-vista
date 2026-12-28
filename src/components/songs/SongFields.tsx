interface Names {
  title: string;
  composer: string;
}

export function SongFields({ value, onChange }: { value: Names; onChange: (v: Names) => void }) {
  return (
    <>
      <label className="field">
        <span>Titel</span>
        <input type="text" value={value.title} maxLength={120} required autoComplete="off" onChange={(e) => onChange({ ...value, title: e.target.value })} />
      </label>
      <label className="field">
        <span>Komponist oder Interpret (optional)</span>
        <input type="text" value={value.composer} maxLength={120} autoComplete="off" onChange={(e) => onChange({ ...value, composer: e.target.value })} />
      </label>
    </>
  );
}
