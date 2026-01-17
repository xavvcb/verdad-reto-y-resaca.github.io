import { useMemo, useState } from "react";
import Lobby from "./ui/screens/Lobby";
import GameScreen from "./ui/screens/Game";

type Screen = "LOBBY" | "GAME";

export default function App() {
  const [screen, setScreen] = useState<Screen>("LOBBY");
  const [playerNames, setPlayerNames] = useState<string[]>([]);

  const canStart = useMemo(() => playerNames.length >= 2, [playerNames.length]);

  return (
    <div className="tv-app">
      <div key={screen} className={`screen screen-${screen.toLowerCase()}`}>
        {screen === "LOBBY" && (
          <Lobby
            onPlayersChange={setPlayerNames}
            onStart={() => {
              if (!canStart) return;
              setScreen("GAME");
            }}
          />
        )}

        {screen === "GAME" && (
          <GameScreen
            playerNames={playerNames}
            onBackToLobby={() => setScreen("LOBBY")}
          />
        )}
      </div>
    </div>
  );
}
