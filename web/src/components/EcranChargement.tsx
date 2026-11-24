export function EcranChargement() {
  return (
    <div className="ecran-centre" role="status" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <p>Chargement…</p>
    </div>
  );
}
