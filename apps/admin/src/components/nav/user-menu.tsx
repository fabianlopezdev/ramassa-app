/**
 * The user button at the end of the top bar (RAPP-632): her photo, or her
 * initials when she has none. It opens a menu with her name and email, then
 * her account page (RAPP-634) for every team member, the design role included
 * (RAPP-615), the language sub-menu (RAPP-994), and Sign out. The entity
 * portal has no account page, so there the menu keeps the profile photo dialog
 * (RAPP-633) and no language item, because its top bar shows the language
 * menu beside this one. Signing out clears the session; the guard then sends
 * her to /login.
 */
import { AccountAvatar } from '@/components/nav/account-avatar';
import { TOP_BAR_TRIGGER_TONE, type TopBarTone } from '@/components/nav/language-menu';
import { ProfilePhotoDialog } from '@/components/nav/profile-photo-dialog';
import { StaffLanguageRadioItems } from '@/components/nav/staff-language-choice';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { accountDisplayName, useOwnAccount } from '@/lib/own-account';
import { cn } from '@/lib/utils';
import { Link } from '@tanstack/react-router';
import { Camera, ChevronDown, Languages, LogOut, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface UserMenuProps {
  /** The layout passes the app's `logout`. */
  readonly onSignOut: () => Promise<unknown>;
  readonly tone?: TopBarTone;
  /** The team's account page; without it the menu offers the photo dialog. */
  readonly accountPage?: '/account';
}

export function UserMenu({ onSignOut, tone = 'light', accountPage }: UserMenuProps) {
  const { t } = useTranslation(['admin', 'auth', 'common']);
  const { account, reload } = useOwnAccount();
  const [photoOpen, setPhotoOpen] = useState(false);
  if (account === null) return null;
  const name = accountDisplayName(account);

  return (
    <>
      {/* Not modal, so the photo dialog it opens takes focus cleanly (the
      shadcn dropdown-menu-dialog pattern). */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="lg"
            data-testid="user-menu-trigger"
            aria-label={t('admin:userMenu.label', { name })}
            className={cn('h-10 gap-2 rounded-full ps-1 pe-2', TOP_BAR_TRIGGER_TONE[tone])}
          >
            <AccountAvatar
              account={account}
              className={tone === 'brand' ? 'ring-2 ring-white/30' : 'ring-2 ring-primary/15'}
            />
            <span className="hidden max-w-40 truncate text-sm font-medium md:inline">{name}</span>
            <ChevronDown aria-hidden="true" className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="p-0 font-normal">
            <div className="flex items-center gap-3 px-2 py-2 text-start">
              <AccountAvatar account={account} className="size-10" />
              <div className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate text-sm font-semibold text-foreground">{name}</span>
                <span className="truncate text-xs text-muted-foreground">{account.email}</span>
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {accountPage === undefined ? (
              <DropdownMenuItem
                data-testid="user-menu-profile-photo"
                onSelect={() => setPhotoOpen(true)}
              >
                <Camera aria-hidden="true" />
                {t('admin:userMenu.profilePhoto')}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem asChild data-testid="user-menu-account">
                <Link to={accountPage}>
                  <UserRound aria-hidden="true" />
                  {t('admin:userMenu.account')}
                </Link>
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          {accountPage === undefined ? null : (
            <>
              {/* The entity portal keeps its own language menu beside this
              one, so only the staff layout gets the sub-menu (RAPP-994). */}
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger data-testid="user-menu-language">
                    <Languages aria-hidden="true" />
                    {t('common:interfaceLanguageLabel')}
                  </DropdownMenuSubTrigger>
                  {/* Portalled like the shadcn example: the menu scrolls
                  (overflow-y-auto), which would clip a sub-menu inside it. */}
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent>
                      <StaffLanguageRadioItems testIdPrefix="user-menu-language" />
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>
              </DropdownMenuGroup>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem data-testid="staff-sign-out" onSelect={() => void onSignOut()}>
              <LogOut aria-hidden="true" />
              {t('auth:signOutAction')}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {accountPage === undefined ? (
        <ProfilePhotoDialog
          open={photoOpen}
          onOpenChange={setPhotoOpen}
          account={account}
          onChanged={reload}
        />
      ) : null}
    </>
  );
}
