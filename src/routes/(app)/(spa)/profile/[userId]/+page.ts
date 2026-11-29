// Parameterised screens cannot be prerendered (there is no id list). The server renders the empty shell on demand and
// the browser loads the data; Hosting rewrites these paths to the SSR service (hosting/firebase.proposed.json).
export const prerender = false;
