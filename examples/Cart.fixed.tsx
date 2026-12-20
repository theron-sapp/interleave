import { useState } from "react";

export default function Cart() {
  const [quantity, setQuantity] = useState(0);

  function add() {
    setTimeout(() => setQuantity(previous => previous + 1), 80);
  }

  return (
    <section style={{ padding: 24, borderRadius: 16, background: "#f3f1ff", color: "#212039", fontSize: 21 }}>
      <strong>Travel adapter</strong>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 16 }}>
        <output style={{ fontSize: 36, fontWeight: 650 }}>{quantity} in cart</output>
        <button onClick={add} style={{ padding: "12px 24px", background: "#6345df", color: "white",
          border: 0, borderRadius: 10, fontSize: 21 }}>Add item</button>
      </div>
    </section>
  );
}
