/**
 * Une tâche qui traite une liste a échoué quand rien n'est passé : c'est alors
 * la clé ou le service qui est en panne, pas un élément. Un échec isolé reste
 * dans le compte rendu, sans alerter.
 */
export function batchOk({ done, failed }: { done: number; failed: number }): boolean {
  return failed === 0 || done > 0;
}
