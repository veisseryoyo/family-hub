# HTTPS מהימן דרך Tailscale (אופציונלי)

זה לא חובה. התראות ntfy עובדות בלי זה. אם רוצים התראות רגילות של הדפדפן (בלי אפליקציה נוספת), צריך כתובת HTTPS שהטלפון סומך עליה. Tailscale נותן תעודה אמיתית לשם של המכונה שלכם.

**מה צריך:** Tailscale מותקן ב-Umbrel ובטלפון (באותה רשת Tailscale), וגישה למסוף של ה-Umbrel (SSH או "Terminal" בהגדרות Umbrel).

1. נכנסים ל-https://login.tailscale.com/admin/dns . מפעילים **MagicDNS**, ובאזור **HTTPS Certificates** לוחצים **Enable HTTPS**. שם המכונה המלא נראה בעמוד Machines, בצורה `umbrel.something.ts.net`.
2. במסוף של ה-Umbrel מריצים:
   `tailscale serve --bg --https=8443 http://127.0.0.1:8187`
   (אם Tailscale ב-Umbrel רץ בתוך אפליקציה ולא על המכונה עצמה, צריך להריץ את הפקודה בתוך הקונטיינר שלה, ושם הקונטיינר שונה בין גרסאות.)
3. אם העמוד לא נפתח בשלב הבא: `tailscale serve reset` ואז
   `tailscale serve --bg --https=8443 https+insecure://127.0.0.1:8187`
4. בטלפון (כשהוא מחובר ל-Tailscale) פותחים `https://umbrel.something.ts.net:8443` (השם שלכם), נכנסים לאפליקציה, ובבית לוחצים "הפעל התראות". אין יותר אזהרת תעודה.

**חשוב:** המדריך הזה לא נבדק על ה-Umbrel שלכם. הפקודות הן של Tailscale הרגיל, והפרטים (שם הקונטיינר, פורט, http או https בפנים) עשויים להיות שונים אצלכם. אם משהו לא עובד, ntfy ממשיך לעבוד.
