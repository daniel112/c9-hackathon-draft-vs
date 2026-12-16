# Team logos

Pro team logos shown in Draft VS, one PNG per team, named by GRID `team_id` (for example `47351.png` is Cloud9 Kia).

- **Source:** downloaded from [Leaguepedia](https://lol.fandom.com) with `npm run team-logos` (128 px thumbnails of each team's logo file). Leaguepedia text is CC BY-SA; the logos themselves are the trademarks of their teams and are used here only to identify the teams in a non-commercial hackathon project.
- **Overrides:** replace any file by hand (for example with an official logo); the script never overwrites existing files. Delete a file to download it again.
- **Missing teams** show a monogram in the app (currently only TBD-1, a placeholder team with one game). Some Leaguepedia team pages (LYON, Rogue) leave their logo field empty; the script then uses the wiki's usual `{page}logo square.png` file.
- `SOURCES.tsv` (written by the script) lists each file's source URL. It stays local (git-ignored) because it includes GRID team names.
