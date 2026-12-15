/**
 * `document.open()` で文書の中身が書き直されたことを知らせる。
 *
 * `document.open()` はその window と document のイベントの登録をすべて消す (HTML の仕様の
 * "erase all event listeners and handlers")。w3schools の Tryit のように、親が iframe の中身を
 * `document.open()` と `write()` で書くページでは、content script が document_start で登録した
 * リスナーが消え、検査をオンにしても反応しなくなっていた (issue #51)。
 *
 * MutationObserver はイベントの登録ではないので消えない。書き直しでは `<html>` が document から
 * 外れるので、それを合図にする。ページが `<html>` を差し替えた場合にも呼ばれるが、
 * 呼び出し側は登録をやり直すだけ (冪等) なので害は無い。
 */
export function watchDocumentReplaced(doc: Document, onReplaced: () => void): () => void {
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.removedNodes) {
        if (n.nodeType === Node.ELEMENT_NODE) {
          onReplaced();
          return;
        }
      }
    }
  });
  observer.observe(doc, { childList: true });
  return () => observer.disconnect();
}
