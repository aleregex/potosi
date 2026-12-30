/** Where the browser keeps the light that was chosen. */
export const THEME_KEY = "potosi.theme";

/**
 * Runs in the head, before anything is painted: a choice made before is there
 * from the first moment. Without one nothing is set, and the colours follow the
 * system by themselves (`color-scheme` in globals.css).
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
