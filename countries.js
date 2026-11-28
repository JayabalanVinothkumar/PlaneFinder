// Country of registration derived from the ICAO 24-bit address block (ICAO Annex 10).
// Ordered list of [startHex, endHex, country]. Smaller blocks first where they nest.
window.ICAO_BLOCKS = [
  ["4C8000", "4C83FF", "Cyprus"], ["4CA000", "4CAFFF", "Ireland"], ["4CC000", "4CCFFF", "Iceland"],
  ["4D0000", "4D03FF", "Luxembourg"], ["4D2000", "4D23FF", "Malta"], ["4D4000", "4D43FF", "Monaco"],
  ["501C00", "501FFF", "Croatia"], ["502C00", "502FFF", "Latvia"], ["503C00", "503FFF", "Lithuania"],
  ["504C00", "504FFF", "Moldova"], ["505C00", "505FFF", "Slovakia"], ["506C00", "506FFF", "Slovenia"],
  ["507C00", "507FFF", "Uzbekistan"], ["511000", "5113FF", "Estonia"], ["512000", "5123FF", "Macedonia"],
  ["513000", "5133FF", "Bosnia and Herzegovina"], ["514000", "5143FF", "Georgia"], ["515000", "5153FF", "Tajikistan"],
  ["516000", "5163FF", "Montenegro"], ["510000", "5103FF", "Belarus"], ["501000", "5013FF", "Albania"],
  ["600000", "6003FF", "Armenia"], ["600800", "600BFF", "Azerbaijan"], ["683000", "6833FF", "Kazakhstan"],
  ["06A000", "06A3FF", "Qatar"], ["70C000", "70C3FF", "Oman"], ["894000", "894FFF", "Bahrain"],
  ["896000", "896FFF", "United Arab Emirates"], ["899000", "8993FF", "Taiwan"], ["706000", "706FFF", "Kuwait"],
  ["740000", "747FFF", "Jordan"], ["748000", "74FFFF", "Lebanon"], ["738000", "73FFFF", "Israel"],
  ["730000", "737FFF", "Iran"], ["728000", "72FFFF", "Iraq"], ["710000", "717FFF", "Saudi Arabia"],
  ["718000", "71FFFF", "South Korea"], ["760000", "767FFF", "Pakistan"], ["768000", "76FFFF", "Singapore"],
  ["750000", "757FFF", "Malaysia"], ["758000", "75FFFF", "Philippines"], ["880000", "887FFF", "Thailand"],
  ["888000", "88FFFF", "Vietnam"], ["8A0000", "8A7FFF", "Indonesia"], ["C80000", "C87FFF", "New Zealand"],
  ["010000", "017FFF", "Egypt"], ["020000", "027FFF", "Morocco"], ["028000", "02FFFF", "Tunisia"],
  ["0A0000", "0A7FFF", "Algeria"], ["008000", "00FFFF", "South Africa"], ["040000", "040FFF", "Ethiopia"],
  ["04C000", "04CFFF", "Kenya"], ["064000", "064FFF", "Nigeria"], ["0D0000", "0D7FFF", "Mexico"],
  ["0C0000", "0C0FFF", "Panama"], ["E80000", "E80FFF", "Chile"], ["E84000", "E84FFF", "Ecuador"],
  ["E8C000", "E8CFFF", "Peru"], ["0AC000", "0ACFFF", "Colombia"], ["E00000", "E3FFFF", "Argentina"],
  ["E40000", "E7FFFF", "Brazil"],
  ["3C0000", "3FFFFF", "Germany"], ["380000", "3BFFFF", "France"], ["400000", "43FFFF", "United Kingdom"],
  ["440000", "447FFF", "Austria"], ["448000", "44FFFF", "Belgium"], ["450000", "457FFF", "Bulgaria"],
  ["458000", "45FFFF", "Denmark"], ["460000", "467FFF", "Finland"], ["468000", "46FFFF", "Greece"],
  ["470000", "477FFF", "Hungary"], ["478000", "47FFFF", "Norway"], ["480000", "487FFF", "Netherlands"],
  ["488000", "48FFFF", "Poland"], ["490000", "497FFF", "Portugal"], ["498000", "49FFFF", "Czechia"],
  ["4A0000", "4A7FFF", "Romania"], ["4A8000", "4AFFFF", "Sweden"], ["4B0000", "4B7FFF", "Switzerland"],
  ["4B8000", "4BFFFF", "Turkey"], ["4C0000", "4C7FFF", "Serbia"], ["508000", "50FFFF", "Ukraine"],
  ["300000", "33FFFF", "Italy"], ["340000", "37FFFF", "Spain"], ["100000", "1FFFFF", "Russia"],
  ["A00000", "AFFFFF", "United States"], ["C00000", "C3FFFF", "Canada"], ["7C0000", "7FFFFF", "Australia"],
  ["780000", "7BFFFF", "China"], ["840000", "87FFFF", "Japan"], ["800000", "83FFFF", "India"]
].map(([a, b, c]) => [parseInt(a, 16), parseInt(b, 16), c]);

window.countryFromHex = function (hex) {
  if (!hex) return null;
  const n = parseInt(String(hex).replace(/^~/, ""), 16);
  if (Number.isNaN(n)) return null;
  for (const [a, b, c] of window.ICAO_BLOCKS) if (n >= a && n <= b) return c;
  return null;
};
