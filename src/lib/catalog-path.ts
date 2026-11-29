/** File name of a lesson inside .catalog/lessons. Ids are URL-safe but may contain dots and non-ASCII letters. */
export function catalogFileName(id: string): string {
	return encodeURIComponent(id) + '.json';
}
