// Parameterised screens cannot be prerendered (there is no id list). Hosting serves the static /_shell.html for them and
// the browser loads the data (the rewrite is in hosting/firebase.proposed.json).
export const prerender = false;
