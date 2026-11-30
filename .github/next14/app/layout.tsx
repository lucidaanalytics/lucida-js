import type { ReactNode } from "react";
import { Wrap } from "./wrap";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Wrap>{children}</Wrap>
      </body>
    </html>
  );
}
