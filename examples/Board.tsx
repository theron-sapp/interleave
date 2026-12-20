import { matches, type Model } from "../src/model.ts";
import "./board.css";

export type City = "Tokyo" | "Paris";

function Skyline({ city }: { city: City }) {
  const paris = city === "Paris";
  return <svg aria-hidden="true" viewBox="0 0 600 170" preserveAspectRatio="xMidYMid slice">
    <rect width="600" height="170" fill={paris ? "#ffd2aa" : "#bce4fb"} />
    <circle cx={paris ? 500 : 418} cy={paris ? 60 : 76} r="43" fill={paris ? "#fff3c5" : "#ff5c50"} />
    <path d="M225 36h78l-18 -4h-29zm95 17h82l-8 -4h-52zm174 -21h105l-20 -5h-57z" fill="white" opacity=".65"/>
    {paris ? <>
      <path fill="#f3997d" d="M0 115Q170 60 345 95T600 71V170H0Z"/>
      <path fill="#cb6260" d="M222 125V96h43v-8h30v13h48v-9h20v16h60v-9h38v-7h33v16h16V84h35v18h56v70H222Z"/>
      <path fill="#602e52" fillRule="evenodd" d="M426 10h3v15h3q5 69 48 112h-22q-28-52-60 0h-21q40-38 47-112h2zm2 32-10 49h20zM404 81h47v6h-47zm-12 26h72v6h-72z"/>
      <path fill="#803654" d="M150 170v-32q150-29 293-8t157-12v52z"/>
      <path fill="#46264b" d="M151 170v-19l175-17v-8h120v9h40v-9h26v-23h16V90h7v15h22V90h8v16h35v66z"/>
    </> : <>
      <path fill="#739bd1" d="M147 147Q334 107 420 53L458 52Q499 94 612 142v28H147Z"/>
      <path fill="#fff" d="M353 90q45-21 67-37l38-1q12 13 46 34l-40-12 3 9-26-16-7 10-8-6-31 16 9-12z"/>
      <path fill="#4768a3" d="M0 137q108-51 240-28t255-2 105 0v64H0z"/>
      <path fill="#1c3d75" d="M0 136q145-43 274-9t326-21v64H0z"/>
      <g fill="#142c54" transform="translate(513 38)">
        <path d="M13 107V52H51V107M22 51V29H42V51M31 24V2H33V24"/>
        {[0,1,2,3].map(i => <path key={i} transform={`translate(32 ${19 + i*19}) scale(${0.72 + i*.17} 1)`} d="M-35 12Q-20 11 0-5 20 11 35 12l-8 5h-54Z"/>)}
      </g>
      <path fill="#10294b" d="M0 173q242-70 430-25 90-24 170-20v46z"/>
    </>}
  </svg>;
}

export function Board({ selected, fare, search }: {
  selected: City | null; fare: City | null; search: (city: City) => void;
}) {
  return <section className="board">
    <header>
      <strong>Destination</strong>
      {(["Tokyo", "Paris"] as const).map(city =>
        <button key={city} aria-pressed={city === selected} disabled={city === selected}
          onClick={() => search(city)}>{city}</button>)}
    </header>
    <article>
      {fare ? <>
        <Skyline city={fare} />
        <section>
          <small>ROUND TRIP</small>
          <h2>{fare}</h2>
          <span>from <b>{fare === "Tokyo" ? "$824" : "$465"}</b></span>
        </section>
      </> : <p>{selected ? "Searching for flights to " + selected + "…" : "Choose a city to see fares"}</p>}
    </article>
  </section>;
}

export const model: Model = {
  name: "Fare picker",
  watch: root => ({
    Destination: root.querySelector('[aria-pressed="true"]')?.textContent ?? null,
    Showing: root.querySelector("h2")?.textContent ?? null
  }),
  rules: { "The fare must match the selected city": matches("Showing", "Destination") },
  cover: {
    "Two overlapping searches": ({ pending }) => pending.filter(job => !job.site).length >= 2,
    "Latest fare displayed": ({ state }) => state.Showing !== null && state.Showing === state.Destination
  }
};
