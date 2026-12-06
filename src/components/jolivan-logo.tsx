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

/**
 * "PROCESSOS" desenhado com o mesmo esqueleto de letra da logo (altura 50,
 * mesmas espessuras e raios), para os dois lerem como uma marca só. Alinhe
 * pela base com a logo: a altura das letras dela é 50/82 da altura total.
 */
export function ProcessosWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 628.6 50"
      fill="currentColor"
      fillRule="evenodd"
      role="img"
      aria-label="Processos"
      {...props}
    >
      <path transform="translate(0)" d="M0 0H50Q62 0 62 12V22Q62 34 50 34H14.5V50H0ZM14.5 12.7V21.3H44Q47.5 21.3 47.5 17.8V16.2Q47.5 12.7 44 12.7Z" />
      <path transform="translate(68.5)" d="M0 0H50Q62 0 62 12V22Q62 31 55 33.4L64 50H48L39.5 34H14.5V50H0ZM14.5 12.7V21.3H44Q47.5 21.3 47.5 17.8V16.2Q47.5 12.7 44 12.7Z" />
      <path transform="translate(139)" d="M12 0H57.3Q69.3 0 69.3 12V38Q69.3 50 57.3 50H12Q0 50 0 38V12Q0 0 12 0ZM19 12.7Q15 12.7 15 16.7V33.3Q15 37.3 19 37.3H50Q54 37.3 54 33.3V16.7Q54 12.7 50 12.7Z" />
      <path transform="translate(214.8)" d="M12 0H62V12.7H18.5Q14.5 12.7 14.5 16.7V33.3Q14.5 37.3 18.5 37.3H62V50H12Q0 50 0 38V12Q0 0 12 0Z" />
      <path transform="translate(283.3)" d="M0 0H58V12.7H14.5V18.9H52V31.1H14.5V37.3H58V50H0Z" />
      <path transform="translate(347.8)" d="M12 0H64V12.7H18Q14.5 12.7 14.5 15.8Q14.5 18.9 18 18.9H52Q64 18.9 64 30.9V38Q64 50 52 50H0V37.3H46Q49.5 37.3 49.5 34.2Q49.5 31.1 46 31.1H12Q0 31.1 0 19.1V12Q0 0 12 0Z" />
      <path transform="translate(418.3)" d="M12 0H64V12.7H18Q14.5 12.7 14.5 15.8Q14.5 18.9 18 18.9H52Q64 18.9 64 30.9V38Q64 50 52 50H0V37.3H46Q49.5 37.3 49.5 34.2Q49.5 31.1 46 31.1H12Q0 31.1 0 19.1V12Q0 0 12 0Z" />
      <path transform="translate(488.8)" d="M12 0H57.3Q69.3 0 69.3 12V38Q69.3 50 57.3 50H12Q0 50 0 38V12Q0 0 12 0ZM19 12.7Q15 12.7 15 16.7V33.3Q15 37.3 19 37.3H50Q54 37.3 54 33.3V16.7Q54 12.7 50 12.7Z" />
      <path transform="translate(564.6)" d="M12 0H64V12.7H18Q14.5 12.7 14.5 15.8Q14.5 18.9 18 18.9H52Q64 18.9 64 30.9V38Q64 50 52 50H0V37.3H46Q49.5 37.3 49.5 34.2Q49.5 31.1 46 31.1H12Q0 31.1 0 19.1V12Q0 0 12 0Z" />
    </svg>
  );
}
