import { useRef, useState } from "react";
import { Board, type City } from "./Board.tsx";
import type { World } from "../src/model.ts";
export { model } from "./Board.tsx";

export default function FarePicker({ request }: World) {
  const [selected, select] = useState<City | null>(null);
  const [fare, show] = useState<City | null>(null);
  const [pending, count] = useState(0);
  const latest = useRef(0);

  async function search(city: City) {
    const ticket = ++latest.current;
    select(city);
    count(n => n + 1);
    const result = await request(city, { Arrived: { resolve: city } });
    if (ticket === latest.current) show(result);
    count(n => n - 1);
  }

  return <Board selected={selected} fare={pending ? null : fare} search={search} />;
}
