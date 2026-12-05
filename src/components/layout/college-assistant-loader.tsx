"use client";

import dynamic from "next/dynamic";

const CollegeAssistant = dynamic(() => import("./college-assistant"), {
  ssr: false,
});

export default function CollegeAssistantLoader() {
  return <CollegeAssistant />;
}
