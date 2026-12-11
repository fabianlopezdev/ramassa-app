-- The incident screen says what an incident is and who reads it (RAPP-1042).
--
-- WHY
--
-- In the demo of 2026-12-09 a staff member of the club asked that the screen
-- a player opens with "Reportar un incident" first says what an incident is
-- and who reads it, and she wrote the text herself, in Spanish, in three
-- paragraphs. It shows above the incident form, and the club edits it in the
-- dashboard beside the incident form's design.
--
-- HOW
--
-- No table, column or function changes. The incident form's fixed screen
-- (`system_screen` `incident_report`) already has an introduction
-- (`custom_form_screens.intro`, text in the six languages). Her phone draws
-- it under the screen's title, above the questions, and the dashboard's
-- screen editor edits and translates it as the introduction of any other
-- screen. This migration only writes her text there.
--
-- The Spanish is hers, word for word. The other five languages translate
-- it; staff review them in the screen editor as any other translation.
--
-- Only AE Ramassà's form gets it, because the text names Ramassà, and only
-- while the screen has no introduction, so a text staff already wrote stays.
-- `supabase/seed.sql` writes the same text for the local organization, which
-- it creates after the migrations run.

update public.custom_form_screens as screen
   set intro = jsonb_build_object(
  'ca', 'Si has viscut o has vist alguna cosa que no està bé, o que t''ha fet sentir insegura o incòmoda, ens ho pots explicar aquí. Som aquí per escoltar-te.'
        || E'\n\n' || 'Aquesta informació és confidencial i la rebrà l''equip de coordinació de Ramassà.'
        || E'\n\n' || 'Pots triar si ho reportes de manera anònima o amb el teu nom, perquè et puguem contactar. Si tries l''opció anònima, no et podrem contactar per fer-te seguiment.',
  'es', 'Si viviste o viste algo que no está bien, o que te hizo sentir insegura o incómoda, puedes contárnoslo aquí. Estamos para escucharte.'
        || E'\n\n' || 'Esta información es confidencial y será recibida por el equipo de coordinación de Ramassà.'
        || E'\n\n' || 'Puedes elegir si reportarlo de forma anónima o con tu nombre, para que podamos contactarte. Si eliges la opción anónima, no podremos contactarte para darte seguimiento.',
  'en', 'If you experienced or saw something that is not right, or that made you feel unsafe or uncomfortable, you can tell us about it here. We are here to listen to you.'
        || E'\n\n' || 'This information is confidential and will be received by the Ramassà coordination team.'
        || E'\n\n' || 'You can choose whether to report it anonymously or with your name, so that we can contact you. If you choose the anonymous option, we will not be able to contact you to follow up.',
  'fr', 'Si tu as vécu ou vu quelque chose qui ne va pas, ou qui t’a fait te sentir en insécurité ou mal à l’aise, tu peux nous le raconter ici. Nous sommes là pour t’écouter.'
        || E'\n\n' || 'Ces informations sont confidentielles et seront reçues par l’équipe de coordination de Ramassà.'
        || E'\n\n' || 'Tu peux choisir de le signaler de façon anonyme ou avec ton nom, pour que nous puissions te contacter. Si tu choisis l’option anonyme, nous ne pourrons pas te contacter pour assurer un suivi.',
  'ar', 'إذا عشتِ أو رأيتِ شيئًا ليس على ما يرام، أو جعلكِ تشعرين بعدم الأمان أو بعدم الارتياح، يمكنكِ أن تخبرينا به هنا. نحن هنا لنستمع إليكِ.'
        || E'\n\n' || 'هذه المعلومات سرية وسيتلقاها فريق التنسيق في راماسا.'
        || E'\n\n' || 'يمكنكِ أن تختاري الإبلاغ دون ذكر اسمكِ أو باسمكِ، لكي نتمكن من التواصل معكِ. إذا اخترتِ الإبلاغ دون ذكر اسمكِ، فلن نتمكن من التواصل معكِ لمتابعة الأمر.',
  'fa', 'اگر چیزی را تجربه کردید یا دیدید که درست نیست، یا باعث شد احساس ناامنی یا ناراحتی کنید، می‌توانید اینجا آن را با ما در میان بگذارید. ما اینجا هستیم تا به حرف‌های شما گوش دهیم.'
        || E'\n\n' || 'این اطلاعات محرمانه است و تیم هماهنگی راماسا آن را دریافت می‌کند.'
        || E'\n\n' || 'می‌توانید انتخاب کنید که آن را به‌صورت ناشناس گزارش دهید یا با نام خودتان، تا بتوانیم با شما تماس بگیریم. اگر گزینهٔ ناشناس را انتخاب کنید، نمی‌توانیم برای پیگیری با شما تماس بگیریم.'),
       updated_at = now()
  from public.custom_forms as form
  join public.organizations as organization on organization.id = form.org_id
 where screen.form_id = form.id
   and organization.slug = 'ramassa'
   and form.system_key = 'incident'
   and screen.system_screen = 'incident_report'
   and not screen.is_archived
   and screen.intro is null;
