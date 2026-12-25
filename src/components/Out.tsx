import type { ComponentProps } from "react";

// A link to somewhere else, in a new tab.
export const Out = (props: ComponentProps<"a">) => <a target="_blank" rel="noopener noreferrer" {...props} />;
