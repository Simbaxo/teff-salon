const interaction =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#205943] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:translate-y-0";

export const tabBar =
  "flex flex-wrap gap-1 rounded-2xl border border-neutral-200 bg-white p-1 shadow-sm";

export function customerTab(current: boolean) {
  return interaction +
    " flex-auto px-1 py-2 text-xs sm:px-3 sm:text-sm " +
    (current
      ? "border-[#205943] bg-[#205943] text-white shadow-[inset_0_-3px_0_#e5c780] active:bg-[#113727]"
      : "border-transparent bg-white text-neutral-700 hover:border-emerald-200 hover:bg-emerald-50 hover:text-[#205943] active:bg-emerald-100");
}

export const btn =
  interaction +
  " border-neutral-300 bg-white px-3 text-sm text-[#205943] hover:border-[#205943] hover:bg-emerald-50 active:bg-emerald-100";

export const primary =
  interaction +
  " border-[#205943] bg-[#205943] px-3 text-sm text-white hover:bg-[#174431] active:bg-[#113727]";

export const field =
  "min-h-11 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 text-base focus:border-[#205943] focus:outline-2 focus:outline-offset-1 focus:outline-[#205943]";
