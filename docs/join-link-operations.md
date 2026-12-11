# Shared join link: operations (RAPP-1056)

One link that the club posts in the team's WhatsApp group. A player opens it on her phone, types
her own email address and presses the button. From then on she signs in to the phone app exactly
like a player that staff invited by email only. The same page shows a button that installs the
Android app, when an install address is set.

There is no control for this in the dashboard. Everything below runs in the Supabase SQL editor of
the project, as the database owner. Run it on staging first.

## How it works

- The link is `https://<dashboard-host>/join#<token>`. The token sits after the `#`, which a browser
  never sends to a server, so it is in no access log and no referrer.
- The token is 32 random bytes. The database keeps only its SHA-256 digest, so the raw token is
  shown once, when the link is created. Store it where the club keeps its WhatsApp text, and nowhere
  in the repository or the vault.
- A join creates her empty account and a 30-day invitation, named after the staff member who owns
  the link. She gets her sign-in code from the app. If she never finishes joining, the nightly purge
  removes her account 30 days later.
- The page answers the same way for every address and every token, so it never tells whether an
  address already has an account.
- Limits: 60 joins per link in any hour and 150 in any day, plus the optional `max_uses`. A link
  stops working when its owner leaves the team or loses the permission to invite players, and while
  more than one organisation exists.

## Create a link

The owner is an active team member with the permission to invite players. Her address is used once
to find her; it is not stored on the link.

```sql
select private.create_join_link(
  p_owner_email => 'owner@example.com',
  p_label       => 'Team WhatsApp, first download'
);
```

The result is the raw token. Build the link `https://<dashboard-host>/join#<token>` and copy it
into the WhatsApp message. It cannot be shown again; a lost token means a new link.

Optional arguments: `p_max_uses => 60` for a limit, `p_expires_at => '2027-01-31'` for an expiry.
Leave both out for no limit and no expiry.

## List the links

```sql
select id, label, created_at, disabled_at, max_uses, use_count, expires_at, last_used_at, install_url
from private.join_links
order by created_at desc;
```

## Switch a link off

Takes effect at once. The page keeps answering the same way, and nothing is created.

```sql
update private.join_links set disabled_at = now() where id = '<link id>';
```

## Switch it on again

```sql
update private.join_links set disabled_at = null where id = '<link id>';
```

## Set or remove a limit

```sql
update private.join_links set max_uses = 60 where id = '<link id>';
update private.join_links set max_uses = null where id = '<link id>';
```

A link at its limit still shows the download button, so a player who already joined can come back
for the app.

## Set the Android install address

Set it after each Android build. Only `https://` addresses are accepted. With no address the page
shows no download button. On an iPhone the button stays hidden and the page says the iPhone app
comes later.

```sql
update private.join_links set install_url = 'https://<install address>' where id = '<link id>';
update private.join_links set install_url = null where id = '<link id>';
```

## Who joined through a link

```sql
select invite.created_at, invite.email, invite.accepted_at, invite.expires_at
from public.invites invite
where invite.join_link_id = '<link id>'
order by invite.created_at;
```

`accepted_at` is filled once she has finished the wizard in the app. The dashboard's invitation
list shows these invitations too, under the link owner's name, and staff can renew or cancel them
there as usual. The audit log records each join as "Invitation created through the shared link".
