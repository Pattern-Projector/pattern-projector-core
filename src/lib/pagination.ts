/**
 * Expands a range string (e.g. "1-3,0") into a flat array of page strings (e.g. ["1","2","3","0"])
 * Handles ">" character which fills the rest of the column/row with blanks ("0")
 */
export const getFlatRangeArray = (range: string, total: number, cols: number): string[] => {
  const commaParts = (range || `1-${total}`).split(",");
  const result: string[] = [];
  commaParts.forEach(commaPart => {
    const parts = commaPart.split(/([>])/).map(p => p.trim()).filter(Boolean);
    parts.forEach(p => {
      if (p === ">") {
        const fillCount = (cols - (result.length % cols)) % cols;
        for (let i = 0; i < fillCount; i++) result.push("0");
      } else if (p.includes("-")) {
        const [s, e] = p.split("-");
        const start = parseInt(s) || 1, end = e === "" ? total : parseInt(e) || total;
        for (let i = start; i <= end; i++) result.push(i.toString());
      } else if (p !== "") {
        result.push(p);
      }
    });
  });
  return result;
};

/**
 * Compresses a flat array of page strings back into range format (e.g. ["1","2","3"] -> "1-3")
 * Treats blank pages ("0") or non-numeric entries as sequence breaks.
 */
export const compressRangeArray = (flat: string[]): string => {
  if (flat.length === 0) return "";
  const result: string[] = [];
  let i = 0;
  while (i < flat.length) {
    const val = flat[i];
    const num = parseInt(val);

    // Treat blank pages (0) or non-numeric entries as sequence breaks
    if (val === "0" || isNaN(num)) {
      result.push(val);
      i++;
      continue;
    }

    let start = num;
    let last = num;
    let j = i + 1;
    while (j < flat.length) {
      const nextVal = flat[j];
      const nextNum = parseInt(nextVal);
      if (!isNaN(nextNum) && nextVal !== "0" && nextNum === last + 1) {
        last = nextNum;
        j++;
      } else { break; }
    }
    result.push(start === last ? start.toString() : `${start}-${last}`);
    i = j;
  }
  return result.join(",");
};
