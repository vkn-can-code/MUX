import React from "react";
import { Outlet } from "react-router-dom";

import { Titlebar } from "@/renderer/components/titlebar";

export default function BaseLayout() {
  return (
    <div className="h-screen flex flex-col overflow-hidden">
      <Titlebar />
      <main className="flex-1 pt-12 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
