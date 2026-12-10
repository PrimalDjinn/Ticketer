/** A signed acknowledge or resolve link from a page: does it, once (utils/pages/links.ts). */
export default defineEventHandler((event) => handlePageLink(event, 'POST'))
