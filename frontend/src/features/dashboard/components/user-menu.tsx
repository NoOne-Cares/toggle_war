import { Link } from "react-router-dom";
import {
  ChevronsUpDown,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
} from "lucide-react";

import type { Role } from "@/types/role";
import { useLogout } from "@/features/dashboard/hooks/use-logout";
import { useTheme, type ThemePreference } from "@/components/theme-provider";
import { useAppSelector } from "@/store/hooks";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function initialsOf(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function UserMenu({ role }: { role: Role }) {
  const user = useAppSelector((s) => s.auth.user);
  const { preference, setTheme } = useTheme();
  const logout = useLogout();

  const name = user?.displayName ?? "Account";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Account menu"
          className="group flex h-12 w-full items-center gap-2.5 rounded-md px-2 text-left outline-none transition-colors duration-150 ease-apple hover:bg-contrast-higher/[0.05] focus-visible:shadow-[0_0_0_0.1875rem_hsl(var(--color-primary-h)_var(--color-primary-s)_var(--color-primary-l)/0.4)] data-[state=open]:bg-contrast-higher/[0.07]"
        >
          <Avatar className="size-8">
            {user?.photoUrl ? (
              <AvatarImage
                src={user.photoUrl}
                alt=""
                className="object-cover"
              />
            ) : null}
            <AvatarFallback>{initialsOf(name)}</AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-tight font-medium text-contrast-higher">
              {name}
            </span>
            <span className="block truncate text-xs leading-tight text-contrast-medium capitalize">
              {role}
            </span>
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-contrast-low" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={8}
        className="w-56 rounded-xl p-1.5"
      >
        <DropdownMenuLabel className="px-2.5 py-1.5">
          <span className="block truncate text-sm font-medium text-contrast-higher">
            {name}
          </span>
          {user?.email ? (
            <span className="block truncate text-xs font-normal text-contrast-medium">
              {user.email}
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <Link to="/me">
            <Settings />
            Settings
          </Link>
        </DropdownMenuItem>

        <DropdownMenuLabel className="px-2.5 pt-2 pb-1 text-2xs font-medium text-contrast-medium">
          Appearance
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={preference}
          onValueChange={(value) => setTheme(value as ThemePreference)}
        >
          <DropdownMenuRadioItem value="light">
            <Sun className="size-4" />
            Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon className="size-4" />
            Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor className="size-4" />
            System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={logout}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
