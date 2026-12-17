import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@/lib/zodResolver";
import {
  showSettingsPatch,
  showSettingsSchema,
  showSettingsValues,
  type ShowSettingsValues,
} from "@/lib/schemas/shows";
import type { Show, ShowSettingsPatch } from "@/types/shows";

const SAVE_DELAY_MS = 600;

/** A show's settings form: seeded once per show, then each change is saved after a pause. */
export function useShowSettingsForm(show: Show | undefined, save: (p: ShowSettingsPatch) => void) {
  const form = useForm<ShowSettingsValues>({
    resolver: zodResolver(showSettingsSchema),
    defaultValues: show ? showSettingsValues(show) : undefined,
  });
  const seededFor = useRef<number | null>(show?.id ?? null);
  const seeding = useRef(false);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (!show || seededFor.current === show.id) return;
    seededFor.current = show.id;
    seeding.current = true;
    form.reset(showSettingsValues(show));
    seeding.current = false;
  }, [show, form]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        if (seeding.current) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          const parsed = showSettingsSchema.safeParse(values);
          if (parsed.success) saveRef.current(showSettingsPatch(parsed.data));
        }, SAVE_DELAY_MS);
      },
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [form]);

  return form;
}
