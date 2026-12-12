import { useId } from "react";
const paths = {
  microphone: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6",
  bridge: "M2 19h20M2 13h20M4 19V6m16 13V6M2 9h4m12 0h4M4 6c4 8 12 8 16 0M8 11v2m8-2v2",
  pin: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  map: "M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3ZM9 3v15m6-12v15",
  chat: "M21 12a9 9 0 0 1-13 8l-6 2 2-6a9 9 0 1 1 17-4ZM8 10h8m-8 4h5",
  inbox: "M3 14l3-9h12l3 9v6H3Zm0 0h5l2 3h4l2-3h5",
  profile: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0Z",
  close: "M6 6l12 12M6 18 18 6",
  reset: "M4 5v6h6M4 11a8 8 0 1 1 1 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  shield: "M4 5l8-3 8 3v7q0 6-8 10-8-4-8-10ZM9 11l2 2 4-4",
  check: "M4 12l5 5L20 6",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14",
  edit: "m4 16 12-12 4 4-12 12-5 1Zm10-10 4 4M13 21h8",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 16v-5m0-3v.1",
};
export function Icon({ name, size = 19 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function BridgeLandscape() {
  const prefix = useId();
  return (
    <svg className="tb-landscape" viewBox="0 0 570 500" aria-hidden="true">
      <defs>
        <clipPath id={prefix + "tb-view"}>
          <path d="M22 483V268a263 263 0 0 1 526 0v215Z" />
        </clipPath>
        <linearGradient id={prefix + "tb-sky"} x2="0" y2="1">
          <stop stopColor="#a1cfcb" />
          <stop offset=".75" stopColor="#fff0cd" />
        </linearGradient>
        <linearGradient id={prefix + "tb-river"} x2="0" y2="1">
          <stop stopColor="#c6e8d4" />
          <stop offset="1" stopColor="#52a9a5" />
        </linearGradient>
        <path id={prefix + "tb-cypress"} d="M0 0Q-23-27 0-113Q23-27 0 0Z" />
        <g id={prefix + "tb-leaf"}>
          <path d="M0 0Q-7-43 4-99" fill="none" stroke="currentColor" strokeWidth="3" />
          <path
            d="M0-19q-22-1-26-26Q-3-42 0-19m-2-32q-17-2-19-22 18 5 19 22M1-37q-2-24 21-32Q21-48 1-37m2-40Q-7-98 10-117q7 23-7 40"
            fill="currentColor"
          />
        </g>
      </defs>
      <g clipPath={"url(#" + prefix + "tb-view)"}>
        <path fill={"url(#" + prefix + "tb-sky)"} d="M0 0H570V500H0Z" />
        <circle cx="330" cy="176" r="73" fill="#ffbf78" />
        <g fill="#fff6df" opacity=".82">
          <path d="M25 160h213q-8-11-34-9-12-29-49-16-28-49-64 1-36-6-66 24" />
          <path d="M382 122h185l-8-42q-35-8-62 19-33-25-61 10-38-5-54 13" />
        </g>
        <g fill="none" stroke="#225956" strokeWidth="3" strokeLinecap="round">
          <path d="M235 91q14-2 18 8 3-11 16-13m-62 29q11-1 15 8 5-9 13-10m39-44q7 1 10 6 3-7 10-7" />
        </g>
        <path fill="#90b6a5" d="M0 180Q85 175 205 251L305 273Q442 203 570 184V350H0Z" />
        <path
          fill="#78a9a0"
          d="M186 273v-46h20v-29h10v-14h5v14h9v36h8v-16h23v27h13v-46l20-9v53h11v-21h32v25h12v-45h6v-27h13v-17h5v18h7v71h9v-40h19v61Z"
        />
        <path fill="#4b8e80" d="M0 226q128-24 234 35 83 15 168-25t168-6v113H0Z" />
        <path fill={"url(#" + prefix + "tb-river)"} d="M0 296H570V500H0Z" />
        <path
          fill="#ffefbf"
          d="M303 297h62l-14 8 26 4-63 6 49 6-116 8 80 5-36 7 101 5-64 4 23 5-98 4 69 5-35 4 68 3-20 4-89 3 40-6-62-5 49-5-32-7 60-9-46-9 17-4-49-4 89-10-38-6 43-4Z"
        />
        <g fill="#215e59">
          <use href={"#" + prefix + "tb-cypress"} x="94" y="304" />
          <use href={"#" + prefix + "tb-cypress"} transform="translate(121 304) scale(.75)" />
          <use href={"#" + prefix + "tb-cypress"} transform="translate(456 302) scale(.8)" />
          <use href={"#" + prefix + "tb-cypress"} transform="translate(477 303) scale(1.2)" />
        </g>
        <path
          fill="#215956"
          d="M0 263H570V332H490Q437 247 391 331H373Q283 206 193 331H175Q129 249 76 331H0Z"
        />
        <path d="M0 260H570M0 245H570" stroke="#184949" strokeWidth="4" />
        <path
          d={Array.from({ length: 31 }, (_, post) => `M${post * 19} 245v15`).join(" ")}
          stroke="#184949"
          strokeWidth="2"
        />
        <path d="M0 264H570" stroke="#f6bf83" strokeWidth="6" />
        <path fill="#347869" d="M0 308q192 10 211 59L0 413ZM570 303q-196 42-204 89l204 33Z" />
        <path d="M0 360q73-18 197 61 77 45 189-9 71-40 184-43v152H0Z" fill="#194f4c" />
        <path d="M0 412q70-15 162 43 142 63 267-18 48-27 141-30v93H0Z" fill="#113f3d" />
        <g color="#79ada0">
          <use href={"#" + prefix + "tb-leaf"} transform="translate(73 465) rotate(-9) scale(1.4)" />
          <use href={"#" + prefix + "tb-leaf"} transform="translate(422 490) rotate(25) scale(1.1)" />
        </g>
        <g color="#e4b36f">
          <use href={"#" + prefix + "tb-leaf"} transform="translate(108 451) rotate(19) scale(.81)" />
          <use href={"#" + prefix + "tb-leaf"} transform="translate(514 445) rotate(-7) scale(1.15)" />
        </g>
        <path fill="#f5d398" d="M67 500Q400 447 268 428Q145 411 304 392Q206 413 314 419Q508 432 264 500Z" />
        <path fill="#f09b70" d="M273 376q-4 9-30 5 18 18 47-3Z" />
        <path d="M265 374l11 10" stroke="#184949" strokeWidth="2" />
      </g>
    </svg>
  );
}
