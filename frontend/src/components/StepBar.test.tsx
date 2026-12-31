// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StepBar } from "@/components/StepBar";

afterEach(cleanup);

it("marks the current step, and goes only to steps that can be reached", () => {
  const onStep = vi.fn();
  render(
    <StepBar steps={["Pick", "Arrange", "Options"]} current={1} reachable={1} onStep={onStep} />,
  );
  const step = (name: RegExp) => screen.getByRole("button", { name });
  expect(step(/Arrange/).getAttribute("aria-current")).toBe("step");
  expect(step(/Pick/).hasAttribute("aria-current")).toBe(false);
  expect(step(/Options/).hasAttribute("disabled")).toBe(true);
  fireEvent.click(step(/Options/));
  expect(onStep).not.toHaveBeenCalled();
  fireEvent.click(step(/Pick/));
  expect(onStep).toHaveBeenCalledWith(0);
});
