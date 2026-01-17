import { useEffect, useState } from "react";

export default function Lobby(props: {
  onPlayersChange: (names: string[]) => void;
  onStart: () => void;
}) {
  const [names, setNames] = useState<string[]>(["Jugador 1", "Jugador 2", "Jugador 3", "Jugador 4"]);

  useEffect(() => {
    props.onPlayersChange(names.filter((n) => n.trim().length > 0));
  }, [names]);

  function setName(i: number, value: string) {
    setNames((prev) => prev.map((n, idx) => (idx === i ? value : n)));
  }

  function addPlayer() {
    setNames((prev) => [...prev, `Jugador ${prev.length + 1}`]);
  }

  function removePlayer(i: number) {
    setNames((prev) => prev.filter((_, idx) => idx !== i));
  }

  const validNames = names.filter((n) => n.trim().length > 0);
  const canStart = validNames.length >= 2;

  return (
    <div className="layout-lobby">
      <div className="lobby-hero">
        <div className="lobby-brand">
          <div className="lobby-title">Verdad, Reto y Resaca</div>
          <div className="lobby-subtitle">
            Añade jugadores (2–10). Luego conectas el portátil a la TV y fullscreen.
          </div>
          <div className="lobby-tagline">
            Aquí no gana el mejor, gana el más sinvergüenza
          </div>
        </div>

        <div className="lobby-art" aria-hidden>
          <svg viewBox="0 0 320 320" width="260" height="260">
            <defs>
              <radialGradient id="pgGlow" cx="35%" cy="25%" r="70%">
                <stop offset="0%" stopColor="rgba(255,255,255,0.95)" />
                <stop offset="40%" stopColor="rgba(255,202,69,0.85)" />
                <stop offset="70%" stopColor="rgba(139,233,255,0.55)" />
                <stop offset="100%" stopColor="rgba(170,120,255,0.25)" />
              </radialGradient>
              <linearGradient id="pgEdge" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="rgba(255,255,255,0.42)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0.08)" />
              </linearGradient>
              <filter id="pgBlur" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="8" />
              </filter>
            </defs>

            <circle cx="160" cy="160" r="110" fill="url(#pgGlow)" opacity="0.95" />
            <circle cx="160" cy="160" r="112" fill="none" stroke="url(#pgEdge)" strokeWidth="2" opacity="0.9" />

            <g opacity="0.22" filter="url(#pgBlur)">
              <circle cx="92" cy="120" r="16" fill="rgba(255,255,255,0.9)" />
              <circle cx="230" cy="140" r="10" fill="rgba(255,255,255,0.85)" />
              <circle cx="200" cy="230" r="14" fill="rgba(255,255,255,0.8)" />
            </g>

            <g opacity="0.55">
              <path d="M55 170c35 34 82 52 129 52 37 0 73-11 106-31" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
              <path d="M60 150c42-44 95-64 155-58 18 2 35 6 51 12" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="2" />
            </g>

            <g opacity="0.75">
              <circle cx="110" cy="145" r="4" fill="rgba(255,255,255,0.65)" />
              <circle cx="138" cy="205" r="3" fill="rgba(255,255,255,0.55)" />
              <circle cx="210" cy="175" r="3" fill="rgba(255,255,255,0.55)" />
              <circle cx="190" cy="125" r="2.5" fill="rgba(255,255,255,0.5)" />
            </g>
          </svg>
        </div>
      </div>

      <div className="lobby-bg-anim" aria-hidden>
        <span className="lobby-blob blob-a" />
        <span className="lobby-blob blob-b" />
        <span className="lobby-blob blob-c" />
      </div>

      <div className="card lobby-panel">
        <div className="section-head" style={{ marginBottom: 12 }}>
          <div className="label">Jugadores</div>
          <div className="section-badge">{validNames.length} / 10</div>
        </div>

        <div className="lobby-list">
          {names.map((n, i) => (
            <div key={i} className="lobby-row">
              <input
                className="input"
                value={n}
                onChange={(e) => setName(i, e.target.value)}
                placeholder={`Jugador ${i + 1}`}
              />
              <button className="btn" onClick={() => removePlayer(i)} disabled={names.length <= 2}>
                Quitar
              </button>
            </div>
          ))}
        </div>

        <div className="lobby-actions">
          <button className="btn" onClick={addPlayer} disabled={names.length >= 10}>
            + Jugador
          </button>

          <button className="btn btn-primary" onClick={props.onStart} disabled={!canStart}>
            Empezar partida ({validNames.length})
          </button>
        </div>
      </div>
    </div>
  );
}
