/** Imagem escolhida e ainda não enviada. O `id` é o da mensagem: reenviar depois de uma falha não duplica. */
export type TeamImage = { id: string; file: File };

const TYPES = ["image/jpeg", "image/png", "image/webp"];
export const TEAM_IMAGE_ACCEPT = TYPES.join(",");
const MAX_IMAGES = 10;
const MAX_BYTES = 25 * 1024 * 1024;

/** Junta os arquivos aos já escolhidos, ou explica por que não dá (aí nenhum entra). */
export function addTeamImages(current: TeamImage[], files: File[]): { images: TeamImage[]; problem: string } {
  let problem = "";
  if (files.some((f) => !TYPES.includes(f.type))) problem = "Aqui só dá para enviar imagens (JPEG, PNG ou WebP).";
  else if (files.some((f) => f.size === 0)) problem = "Uma das imagens está vazia.";
  else if (files.some((f) => f.size > MAX_BYTES)) problem = "Cada imagem pode ter até 25 MB.";
  else if (current.length + files.length > MAX_IMAGES) problem = `Envie até ${MAX_IMAGES} imagens por vez.`;
  return problem ? { images: current, problem } : { images: [...current, ...files.map((file) => ({ id: crypto.randomUUID(), file }))], problem };
}
