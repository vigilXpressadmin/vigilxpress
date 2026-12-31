const STEPS = [
  { title: "Choose", desc: "Pick from kitchens near you." },
  { title: "Pay", desc: "One secure Paystack checkout." },
  { title: "Confirm", desc: "The kitchen accepts your order." },
  { title: "Prepare", desc: "Your food is cooked fresh." },
  { title: "Delivery", desc: "A rider brings your order to your door." },
] as const;

export default function Journey() {
  return (
    <section className="bg-[#F7F5F2] px-5 py-14" id="how">
      <div className="mx-auto max-w-wrap">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#EF7F31]">
          How it works
        </p>
        <h2 className="mt-2 text-[26px] !font-semibold !leading-tight !tracking-tight text-[#333A3D]">
          From kitchen to door, watchfully.
        </h2>
        <p className="mt-3 max-w-[56ch] text-[15px] leading-relaxed text-[#5B6266]">
          Five steps. Every one recorded and timestamped, so you always know
          where your order is.
        </p>

        <ol className="relative mt-8 max-w-2xl space-y-6 before:absolute before:left-[15px] before:top-2 before:h-[calc(100%-1rem)] before:w-px before:bg-[#EF7F31]/30">
          {STEPS.map((step, index) => (
            <li key={step.title} className="relative flex gap-4">
              <span className="z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EF7F31] text-sm font-semibold text-white">
                {index + 1}
              </span>
              <div className="min-w-0 pt-0.5">
                <h3 className="text-base !font-semibold !leading-normal !tracking-normal text-[#333A3D]">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#5B6266]">{step.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
