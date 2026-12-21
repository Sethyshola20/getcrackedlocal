/**
 * Decorative colors for the illustration, one pair per role. Dark keeps the
 * original hardcoded values; light is its counterpart on the app's light
 * background. Same geometry in both themes.
 */
const STACK_ART_STYLES = `
.stack-art {
  --stk-top-a: #323232;
  --stk-top-b: #202020;
  --stk-face: #1e1e1e;
  --stk-face-edge: #676767;
  --stk-face-focus: #c0c0c0;
  --stk-side: #181818;
  --stk-side-edge: #4f4f4f;
  --stk-inner-edge: #595959;
  --stk-detail: #bdbdbd;
  --stk-detail-line: #d3d3d3;
  --stk-detail-fill: #d2d2d2;
  --stk-connector: #878787;
  --stk-node: #d1d1d1;
  --stk-node-center: #e3e3e3;
  --stk-ridge: #dfdfdf;
}
[data-theme="light"] .stack-art {
  --stk-top-a: #e3e1db;
  --stk-top-b: #d5d2cb;
  --stk-face: #f0efec;
  --stk-face-edge: #b5b2aa;
  --stk-face-focus: #56534e;
  --stk-side: #e4e2dd;
  --stk-side-edge: #c0bdb6;
  --stk-inner-edge: #bdbab2;
  --stk-detail: #8f8c84;
  --stk-detail-line: #56534e;
  --stk-detail-fill: #75726a;
  --stk-connector: #a5a29a;
  --stk-node: #6b6862;
  --stk-node-center: #3a3835;
  --stk-ridge: #75726a;
}
`;

export function StackIllustration() {
  return (
    <div className="stack-art" aria-hidden="true">
      <style>{STACK_ART_STYLES}</style>
      <div className="art-grid" />
      <span className="art-tag top">ABSTRACTIONS ↑</span>
      <svg viewBox="0 0 380 320" className="stack-svg">
        <defs>
          <linearGradient id="stackTop" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: "var(--stk-top-a)" }} />
            <stop offset="1" style={{ stopColor: "var(--stk-top-b)" }} />
          </linearGradient>
        </defs>
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(0,${i * 51})`}>
            <path
              d="M84 107 L194 47 L307 107 L194 170 Z"
              style={{
                fill: i === 0 ? "url(#stackTop)" : "var(--stk-face)",
                stroke:
                  i === 1 ? "var(--stk-face-focus)" : "var(--stk-face-edge)",
              }}
              strokeWidth="1.1"
            />
            <path
              d="M84 107 V121 L194 183 L307 121 V107 L194 170Z"
              style={{
                fill: "var(--stk-side)",
                stroke: "var(--stk-side-edge)",
              }}
              strokeWidth="1"
            />
            <path
              d="M194 170V183"
              style={{ stroke: "var(--stk-inner-edge)" }}
            />
            {i === 0 && (
              <>
                <path
                  d="M156 109l38-21 39 21-39 22z"
                  style={{
                    fill: "var(--stk-detail)",
                    stroke: "var(--stk-detail-line)",
                  }}
                  fillOpacity=".1"
                />
                <path
                  d="M169 109l25-14 26 14-26 14z"
                  style={{ fill: "var(--stk-detail-fill)" }}
                  fillOpacity=".3"
                />
                {[0, 1, 2, 3].map((k) => (
                  <g key={k}>
                    <path
                      d={`M${149 - k * 9} ${104 - k * 5}l-13 -7M${201 + k * 9} ${84 + k * 5}l13 -7M${237 + k * 9} ${115 + k * 5}l13 7M${188 - k * 9} ${135 - k * 5}l-13 7`}
                      style={{ stroke: "var(--stk-detail)" }}
                      strokeOpacity=".5"
                    />
                  </g>
                ))}
              </>
            )}
          </g>
        ))}
        <path
          d="M42 202h26l19 11M308 159l22-13h31M194 285v20"
          fill="none"
          style={{ stroke: "var(--stk-connector)" }}
          strokeWidth="1"
          strokeDasharray="3 4"
        />
        <circle cx="42" cy="202" r="3" style={{ fill: "var(--stk-node)" }} />
        <circle cx="361" cy="146" r="3" style={{ fill: "var(--stk-node)" }} />
        <path
          d="M86 107l108-60 113 60"
          fill="none"
          style={{ stroke: "var(--stk-ridge)" }}
          strokeOpacity=".6"
        />
        <circle cx="194" cy="109" r="3" style={{ fill: "var(--stk-node-center)" }} />
      </svg>
      <span className="art-label one">
        <i />
        YOUR CODE
      </span>
      <span className="art-label two">
        <i />
        THE RUNTIME
      </span>
      <span className="art-label three">
        <i />
        THE HARDWARE
      </span>
      <span className="art-tag bottom">↓ UNDERSTANDING</span>
      <span className="art-cross a">+</span>
      <span className="art-cross b">+</span>
    </div>
  );
}
