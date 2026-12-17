export default function InsightWaves() {
  return (
    <svg
      className="waves"
      viewBox="0 0 600 180"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {/* Offset neighboring curves in both shape and time to form the moving header ribbon. */}
      {Array.from({ length: 34 }, (_, i) => (
        <path
          key={i}
          style={{ animationDelay: `${-i * 0.12}s` }}
          d={`M0 ${150 + i * 2} C200 ${200 - i * 7} 310 ${-10 + i * 8} 600 ${120 - i * 3}`}
          fill="none"
          stroke="currentColor"
          strokeWidth=".85"
        />
      ))}
    </svg>
  );
}
