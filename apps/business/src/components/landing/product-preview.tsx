"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";

import toteAndPhone from "./hero-bag.webp";
import s from "./product-preview.module.css";

// A local example of a brand's item page. No customer lookup or service request.
const examples = [
  {
    name: "Check warranty",
    title: "Warranty active",
    text: "The stitching and hardware on this bag are covered through May 2028.",
  },
  {
    name: "Request a repair",
    title: "Repair service",
    text: "Your bag is identified. Share a photo of the damage for a repair quote.",
  },
  {
    name: "Start a return",
    title: "Return this bag",
    text: "The store checks your order and return window before issuing a label.",
  },
];

export function ProductPreview() {
  const [selected, setSelected] = useState<(typeof examples)[number]>();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  function close() {
    setSelected(undefined);
    if (selected) {
      const index = examples.indexOf(selected);
      requestAnimationFrame(() => buttons.current[index]?.focus({ preventScroll: true }));
    }
  }

  return (
    <section
      className={s.preview}
      data-ui
      aria-label="Interactive example of a customer's item page"
      onKeyDown={(event) => {
        if (selected && event.key === "Escape") close();
      }}
    >
      <Image
        src={toteAndPhone}
        alt="Black leather tote with an NFC mark beside a phone showing the verified tag for Atelier’s Everyday Tote"
        priority
        unoptimized
        className={s.product}
      />
      {selected ? (
        <div className={s.detail} role="status">
          <strong>{selected.title}</strong>
          <p>{selected.text}</p>
          <button type="button" autoFocus onClick={close}>
            <ChevronLeft aria-hidden="true" /> Back to item
          </button>
        </div>
      ) : (
        <div className={s.actions}>
          {examples.map((example, index) => (
            <button
              key={example.name}
              type="button"
              aria-label={example.name}
              onClick={() => setSelected(example)}
              ref={(node) => {
                buttons.current[index] = node;
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}
