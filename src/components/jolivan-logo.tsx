import type { SVGProps } from "react";

/**
 * Logo da Jolivan redesenhada em vetor. Usa `currentColor`: a cor vem do
 * `text-*` do elemento (ou do pai), então acompanha tema e superfície.
 */
export function JolivanLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 528 82"
      fill="currentColor"
      fillRule="evenodd"
      role="img"
      aria-label="Jolivan"
      {...props}
    >
      <path d="M70 0H114L85 56.5C79 69 68 79.5 54 82H0L13.5 55H32.7L28.3 71.7H33.3Z" />
      <path d="M139 32H153.3V71Q153.3 82 141 82H107.3V69.3H137.5Q139 69.3 139 67.8Z" />
      <path d="M172 32H217.3Q229.3 32 229.3 44V70Q229.3 82 217.3 82H172Q160 82 160 70V44Q160 32 172 32ZM179 44.7Q175 44.7 175 48.7V65.3Q175 69.3 179 69.3H210Q214 69.3 214 65.3V48.7Q214 44.7 210 44.7Z" />
      <path d="M236 32H250.7V69.3H288V82H236Z" />
      <path d="M294 32H309.7V82H294Z" />
      <path d="M315 32H329.3L347.5 68Q350.3 70.6 353 68L370.5 32H386L362.5 82H338.5Z" />
      <path d="M404.3 32H427.3L452.7 82H436.7L432 72.7H399L394.3 82H378.3ZM412.5 44Q415.5 42.5 418.5 44L427.7 62.7H403.3Z" />
      <path d="M458.3 32H484.3L510.5 67.5Q513.3 70.5 513.3 67V32H528V82H501.7L476 45.5Q472.7 42 472.7 46V82H458.3Z" />
    </svg>
  );
}
