import { useConfirm } from "@/hooks/useConfirm";
import { nameTaken } from "@/lib/api";

/**
 * Puts one backup back, offering a numbered name when the file's own is in use. False when that
 * offer was declined, so nothing was restored.
 */
export function useRestoreOriginal(restore: (id: number, numbered: boolean) => Promise<unknown>) {
  const confirm = useConfirm();
  return async (id: number): Promise<boolean> => {
    try {
      await restore(id, false);
    } catch (e) {
      const taken = nameTaken(e);
      if (!taken) throw e;
      const accepted = await confirm({
        title: "That name is in use",
        description: `Another file is called "${taken.name}". It stays as it is. Restore this one as "${taken.suggestion}" instead?`,
        confirmText: `Restore as ${taken.suggestion}`,
      });
      if (!accepted) return false;
      await restore(id, true);
    }
    return true;
  };
}
