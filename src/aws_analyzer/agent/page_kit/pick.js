/* Change this, on each piece of a page shown in the app: a click tells the app which piece (its number, nothing else),
   and the app says back which one it's asking about, to outline it. */
(() => {
  const pieces = [...document.querySelectorAll("[data-aa-piece]")];
  for (const piece of pieces) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "aa-change";
    button.textContent = "Change this";
    button.addEventListener("click", () => {
      parent.postMessage({ kind: "aa-change", piece: Number(piece.dataset.aaPiece) }, "*");
    });
    piece.append(button);
  }
  addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.kind !== "aa-picked") return;
    for (const piece of pieces) piece.classList.toggle("aa-picked", Number(piece.dataset.aaPiece) === event.data.piece);
  });
})();
