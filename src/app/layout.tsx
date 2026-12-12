import type { Metadata } from "next";
import { Atkinson_Hyperlegible, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const atkinsonSans = Atkinson_Hyperlegible({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Kietra — Sensory Load Auditor & Audio-Visual Stabilizer",
  description:
    "Deterministic browser-based sensory load auditor and audio-visual stabilizer for Autism, ADHD, SPD, Hyperacusis, and APD.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${atkinsonSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className={`${atkinsonSans.className} min-h-full flex flex-col`}>
        {children}
      </body>
    </html>
  );
}
