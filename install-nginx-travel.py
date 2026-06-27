from pathlib import Path

path = Path("/etc/nginx/sites-available/untitled1.cc")
text = path.read_text()

if "location /travel/ws" in text:
    print("Travel proxy config already present.")
    raise SystemExit(0)

insert = """    location /travel/ws {
        proxy_pass http://127.0.0.1:3579/travel/ws;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 86400;
    }

    location /travel/api/ {
        proxy_pass http://127.0.0.1:3579/travel/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

"""

needle = "    location / {\n        try_files $uri $uri/ $uri/index.html =404;\n    }\n"
if needle not in text:
    raise SystemExit("Could not find nginx static location block; no changes made.")

path.write_text(text.replace(needle, insert + needle, 1))
print("Inserted travel proxy config.")
