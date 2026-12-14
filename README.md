# Memorial website: setup (about 20 minutes)

## 1. Supabase
1. Create a free project at supabase.com.
2. Open `setup.sql`, change `CHANGE-ME-2026` to your family code (8 or more characters), then run it all in **SQL Editor**.
3. **Authentication > Sign In / Providers**: turn on **Allow anonymous sign-ins**.
4. Copy the Project URL and the **publishable/anon** key into `config.js`.

Then run `update.sql` in a new query.

## 2. Make yourself admin
1. **Authentication > Users > Add user**: your email and a strong password (tick auto-confirm).
2. Run in SQL Editor, with your email:

       insert into public.admins select id from auth.users where email = 'you@example.com';

## 3. Put it online
Go to app.netlify.com/drop, drag in the `memorial` folder, and sign up to keep the site. Copy the URL.

## 4. Test before sharing
On your phone: add a story and a photo. Then on another phone, edit it (it asks for the family code)
and check there is no Delete button. Delete it from the first phone.

## Good to know
- Anyone with the link can READ everything. Do not post phone numbers or ID numbers.
- Anyone with the family code can Edit any post except Tributes (writer or admin only). Delete only works on the phone and browser used to post.
- Free Supabase projects pause after about a week without use. Open the dashboard to resume.

## Notes to send the family

    In memory of Mikael and Magdalena Oyugi, 27 December 2026
    Website: [link]
    Family code: [code]

    1. Open the link on your phone.
    2. Choose Home, Gallery, Family or Tributes.
    3. At the bottom press "I am family" and enter the code (only once). Then press the + button and write in any language.
    4. Press Send. It appears immediately.
    5. See a mistake? Press Edit. Only the person who posted can delete.
