// Draw the checkerboard along the folds of the fabric.
function point(column: number, row: number) {
  const x = column * 20
  const y = 14 * Math.sin((column / 8) * Math.PI * 2 - 0.8)
  return [119 + x + row * 2, 51 + y + row * 19]
}
export function Flag() {
  return (
    <svg
      className="flag"
      viewBox="0 0 380 206"
      aria-hidden="true"
      fill="none"
      stroke="#14213b"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        stroke="var(--stripe)"
        strokeWidth="5"
        d="M38 101h45m-16 18h10m-54 19h50m-21 23h11m61 9h83m-63 16h36m100-61h41m-19-19h36"
      />
      <path
        fill="#ffce36"
        strokeWidth="3"
        d="M61 26q3 18 18 20-15 3-18 20-3-17-18-20 15-2 18-20zm209 113q2 15 14 17-12 3-14 17-3-14-14-17 11-2 14-17z"
      />
      <path strokeWidth="4" d="m302 46 12-19m0 32 21-10m-15 25 20 1" />
      <g transform="rotate(16 119 35)">
        <path d="M119 27v170" strokeWidth="11" />
        <path d="M119 27v170" stroke="white" strokeWidth="4" />
        <circle cx="119" cy="26" r="8" fill="#ffce36" strokeWidth="3" />
        {Array.from({ length: 40 }, (_, i) => {
          const col = i % 8,
            row = Math.floor(i / 8),
            fill = (col + row) % 2 ? 'white' : '#14213b'
          return (
            <polygon
              key={i}
              points={[point(col, row), point(col + 1, row), point(col + 1, row + 1), point(col, row + 1)]
                .map((p) => p.join(','))
                .join(' ')}
              stroke={fill}
              fill={fill}
              strokeWidth=".9"
            />
          )
        })}
        <polygon
          points={[
            ...Array.from({ length: 9 }, (_, i) => point(i, 0)),
            ...Array.from({ length: 9 }, (_, i) => point(8 - i, 5)),
          ]
            .map((p) => p.join(','))
            .join(' ')}
          strokeWidth="3.5"
        />
      </g>
    </svg>
  )
}
