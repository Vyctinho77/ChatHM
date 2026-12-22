/**
 * Arquivos colados (Ctrl+V): imagens da área de transferência e arquivos copiados no computador. Com texto junto (célula do Excel,
 * trecho do Word) devolve nada: quem chama cola o texto. Imagem sem nome próprio ("image.png") ganha um com a data.
 */
export function pastedFiles(data: Pick<DataTransfer, "files" | "getData"> | null, now = new Date()): File[] {
  if (!data || data.getData("text/plain")) return [];
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return Array.from(data.files ?? []).map((f, i) =>
    f.name && f.name !== "image.png" ? f : new File([f], `imagem-${stamp}${i ? `-${i + 1}` : ""}.${f.type.split("/")[1] || "png"}`, { type: f.type }),
  );
}

/** Campo de texto em que a pessoa está: o Ctrl+V é dele. */
export function isTextField(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? ""));
}
