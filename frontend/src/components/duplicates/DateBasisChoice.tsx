import { RadioToggle } from "@/components/RadioToggle";

/** Which date the Duplicates date match compares: the content date or the file's date modified. */
export function DateBasisChoice({
  value,
  onChange,
}: {
  value: "content" | "modified";
  onChange: (v: "content" | "modified") => void;
}) {
  return (
    <RadioToggle
      value={value}
      onChange={onChange}
      options={[
        { id: "content", label: "Content date" },
        { id: "modified", label: "Date modified" },
      ]}
    />
  );
}
