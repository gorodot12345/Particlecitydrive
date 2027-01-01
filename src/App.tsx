import { useEffect, useRef } from "react";
import { createGame } from "./game/main.js";
import "./game/style.css";

export default function App() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => createGame(ref.current!), []);
  return <div ref={ref} className="game-root" />;
}
