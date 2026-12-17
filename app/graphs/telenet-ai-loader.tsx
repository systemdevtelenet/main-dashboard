/* From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/young-goat-78
MIT License, Copyright (c) Nawsome */

type Ring = {
  cx: number;
  radius: number;
  color: string;
  times: string;
  dasharray: string;
  dashoffset: string;
  widths: string;
};

// Each ring has its own keyframes for stroke length, rotation offset and thickness.
const rings: Ring[] = [
  {
    cx: 120,
    radius: 105,
    color: "#f42f25",
    times: "0;0.04;0.12;0.32;0.40;0.54;0.62;0.82;0.90;1",
    dasharray: "0 660;0 660;60 600;60 600;0 660;0 660;60 600;60 600;0 660;0 660",
    dashoffset: "-330;-330;-335;-595;-660;-660;-665;-925;-990;-990",
    widths: "20;20;30;30;20;20;30;30;20;20",
  },
  {
    cx: 120,
    radius: 35,
    color: "#f49725",
    times: "0;0.12;0.20;0.40;0.48;0.62;0.70;0.90;0.98;1",
    dasharray: "0 220;0 220;20 200;20 200;0 220;0 220;20 200;20 200;0 220;0 220",
    dashoffset: "-110;-110;-115;-195;-220;-220;-225;-305;-330;-330",
    widths: "20;20;30;30;20;20;30;30;20;20",
  },
  {
    cx: 85,
    radius: 70,
    color: "#255ff4",
    times: "0;0.08;0.28;0.36;0.58;0.66;0.86;0.94;1",
    dasharray: "0 440;40 400;40 400;0 440;0 440;40 400;40 400;0 440;0 440",
    dashoffset: "0;-5;-175;-220;-220;-225;-395;-440;-440",
    widths: "20;30;30;20;20;30;30;20;20",
  },
  {
    cx: 155,
    radius: 70,
    color: "#f42582",
    times: "0;0.08;0.16;0.36;0.44;0.50;0.58;0.78;0.86;1",
    dasharray: "0 440;0 440;40 400;40 400;0 440;0 440;40 400;40 400;0 440;0 440",
    dashoffset: "0;0;-5;-175;-220;-220;-225;-395;-440;-440",
    widths: "20;20;30;30;20;20;30;30;20;20",
  },
];

export default function TelenetAiLoader() {
  return (
    <div className="flex flex-col items-center justify-center gap-3" role="status" aria-label="Analyzing">
      {/* Animate the rings together while the worker prepares the next briefing. */}
      <svg className="size-24 motion-reduce:hidden" viewBox="0 0 240 240" aria-hidden="true">
        {rings.map((ring) => (
          <circle
            key={`${ring.cx}-${ring.radius}`}
            cx={ring.cx}
            cy="120"
            r={ring.radius}
            fill="none"
            stroke={ring.color}
            strokeWidth="20"
            strokeDasharray={ring.dasharray.split(";")[0]}
            strokeDashoffset={ring.dashoffset.split(";")[0]}
            strokeLinecap="round"
          >
            <animate attributeName="stroke-dasharray" dur="2s" repeatCount="indefinite" keyTimes={ring.times} values={ring.dasharray} />
            <animate attributeName="stroke-dashoffset" dur="2s" repeatCount="indefinite" keyTimes={ring.times} values={ring.dashoffset} />
            <animate attributeName="stroke-width" dur="2s" repeatCount="indefinite" keyTimes={ring.times} values={ring.widths} />
          </circle>
        ))}
      </svg>
      {/* The static artwork preserves the loading state for users who reduce motion. */}
      <svg className="hidden size-24 motion-reduce:block" viewBox="0 0 240 240" aria-hidden="true">
        <circle cx="120" cy="120" r="105" fill="none" stroke="#f42f25" strokeWidth="20" strokeDasharray="60 600" strokeLinecap="round" />
        <circle cx="120" cy="120" r="35" fill="none" stroke="#f49725" strokeWidth="20" strokeDasharray="20 200" strokeLinecap="round" />
        <circle cx="85" cy="120" r="70" fill="none" stroke="#255ff4" strokeWidth="20" strokeDasharray="40 400" strokeLinecap="round" />
        <circle cx="155" cy="120" r="70" fill="none" stroke="#f42582" strokeWidth="20" strokeDasharray="40 400" strokeLinecap="round" />
      </svg>
      <span className="text-base font-medium text-[#326b9f]">Analyzing<span className="motion-safe:animate-pulse">...</span></span>
    </div>
  );
}
