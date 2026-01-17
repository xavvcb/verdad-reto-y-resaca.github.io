import type { BoardData, Player, TileType, Zone } from "../../game/types";

function getZone(board: BoardData, position: number): Zone {
  const z = board.zones.find((x) => position >= x.start && position <= x.end);
  return (z?.zone ?? 1) as Zone;
}

function iconForTile(t: TileType): string {
  switch (t) {
    case "RETO":
      return "🔥";
    case "VERDAD":
      return "🗣️";
    case "DECISION":
      return "⚖️";
    case "ECONOMIA":
      return "🪙";
    case "EVENTO":
      return "🎲";
    case "SORPRESA":
      return "✨";
    default:
      return "•";
  }
}

export default function Board(props: {
  board: BoardData;
  players: Player[];
  currentPlayerId: string;
  pulseTile?: number | null;
  trailTile?: number | null;
  highlightPlayerId?: string | null;
}) {
  const { board, players, currentPlayerId, pulseTile, trailTile, highlightPlayerId } = props;

  const highlightPlayer = highlightPlayerId
    ? players.find((p) => p.id === highlightPlayerId)
    : undefined;
  const highlightPos = highlightPlayer?.position;

  const tiles = board.tiles
    .slice()
    .sort((a, b) => a.i - b.i);

  return (
    <div className="board-grid">
      {tiles.map((tile) => {
        const zone = getZone(board, tile.i);
        const zoneClass = zone === 1 ? "zone1" : zone === 2 ? "zone2" : "zone3";

        // Casilla activa = donde está el jugador actual
        const currentPlayer = players.find((p) => p.id === currentPlayerId);
        const isActive = currentPlayer?.position === tile.i;
        const isPulse = pulseTile === tile.i;
        const isTrail = trailTile === tile.i;
        const isFx = highlightPos === tile.i;

        const here = players.filter((p) => p.position === tile.i);

        const typeClass = `type-${tile.type.toLowerCase()}`;

        return (
          <div
            key={tile.i}
            className={`tile ${zoneClass} ${typeClass} ${isActive ? "active" : ""} ${isPulse ? "pulse" : ""} ${isTrail ? "trail" : ""} ${isFx ? "fx" : ""}`}
            title={`Casilla ${tile.i} · ${tile.type} · Zona ${zone}`}
          >
            {isFx && (
              <div className="particle-burst" aria-hidden>
                <span className="particle p1" />
                <span className="particle p2" />
                <span className="particle p3" />
                <span className="particle p4" />
                <span className="particle p5" />
                <span className="particle p6" />
              </div>
            )}
            <div className="tile-top">
              <span>#{tile.i}</span>
              <span className="tile-icon">{iconForTile(tile.type)}</span>
            </div>

            <div className="tile-players">
              {here.map((pl) => {
                const isCurrent = pl.id === currentPlayerId;
                const isHighlight = !!highlightPlayerId && pl.id === highlightPlayerId;
                const frozen = pl.skipTurns ?? 0;
                return (
                  <span
                    key={pl.id}
                    className={`token ${isCurrent ? "current" : ""} ${isHighlight ? "highlight" : ""}`}
                    title={pl.name}
                  >
                    {pl.name.slice(0, 1).toUpperCase()}
                    {(pl.shieldActive || frozen > 0) && (
                      <span className="token-status" aria-hidden>
                        {pl.shieldActive && <span className="token-badge">🛡️</span>}
                        {frozen > 0 && (
                          <span className="token-badge">
                            🧊{frozen > 1 ? <span className="token-badge-count">{frozen}</span> : null}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
