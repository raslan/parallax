import { fireEvent, screen, within } from "@testing-library/react";

export async function openViewOptions(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: /^View & Filter/ }));
  return screen.findByRole("dialog", { name: "View & Filter" });
}

export function closeViewOptions() {
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
}

export async function chooseInViewOptions(group: string, option: string) {
  const sheet = await openViewOptions();
  const switcher = within(sheet).getByRole("radiogroup", { name: group });
  fireEvent.click(within(switcher).getByRole("radio", { name: option }));
  closeViewOptions();
}

export async function viewOptionsOffered() {
  const sheet = await openViewOptions();
  const offered = {
    switches: within(sheet)
      .queryAllByRole("radiogroup")
      .map((g) => g.getAttribute("aria-label")),
    sort: within(sheet).queryByRole("combobox", { name: "Sort" }) !== null,
    name: within(sheet).queryByRole("textbox", { name: "Filter by file name" }) !== null,
    filters: within(sheet).queryByRole("button", { name: "Add filter" }) !== null,
  };
  closeViewOptions();
  return offered;
}

export async function filterByName(value: string) {
  await openViewOptions();
  fireEvent.change(screen.getByRole("textbox", { name: "Filter by file name" }), {
    target: { value },
  });
  closeViewOptions();
}
