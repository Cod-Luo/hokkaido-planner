// Official search result URL scheme. Encode the keyword once, including punctuation in shop names.
export function searchLinks(keyword) {
  const q = encodeURIComponent(keyword.trim())
  return {
    app: 'xhsdiscover://search/result?keyword=' + q + '&target_search=notes',
    web: 'https://www.rednote.com/search_result?keyword=' + q + '&type=51',
  }
}
