# Lokalny test workera SpeciesNet

Instrukcja uruchamia lokalny stack i ręcznie sprawdza klasyfikację zdjęć `.webp` przez workera AI. Zdjęcia i plik `.env` pozostają lokalne — katalog `testowowo/` jest ignorowany przez Git.

## 1. Pobierz gałąź

Jeśli repozytorium jest już sklonowane:

```powershell
git fetch origin
git switch --track -c ai-test-range origin/ai-test-range
```

Jeśli gałąź jest już lokalnie:

```powershell
git switch ai-test-range
git pull
```

## 2. Przygotuj Docker Desktop i `.env`

Uruchom Docker Desktop w trybie Linux containers. Z katalogu repozytorium utwórz `.env`, jeśli jeszcze go nie ma:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Jeżeli port `5432` jest zajęty lub Windows odmawia jego rezerwacji, ustaw w `.env`:

```env
POSTGRES_PORT=5433
DATABASE_URL=postgresql://wildlife:wildlife_local@localhost:5433/wildlife
```

Jeśli zmieniłeś dane RustFS w `.env`, użyj ich również w kroku uploadu zdjęć.

## 3. Uruchom usługi

```powershell
docker compose up -d --wait db rabbitmq rustfs
docker compose run --rm rabbitmq-init
docker compose run --rm storage-init
docker compose --profile app build
docker compose --profile app run --rm migrate
docker compose --profile app up -d --wait --no-deps api ai
docker compose --profile app ps
```

Jeśli bucket jeszcze nie istnieje, `storage-init` może najpierw wypisać `HeadBucket 404`, a potem `make_bucket: captures`. To oznacza, że utworzył bucket.

Pierwszy build obrazu AI może potrwać kilka–kilkanaście minut. Przy pierwszym starcie worker pobierze wagi SpeciesNet do trwałego wolumenu. Poczekaj na `SpeciesNet worker ready`:

```powershell
docker compose logs -f ai
```

Worker przetwarza jedną wiadomość naraz (`prefetch=1`). Na CPU pojedyncze zdjęcie może być klasyfikowane przez kilka sekund.

## 4. Wgraj zdjęcia WebP do lokalnego storage

Umieść zdjęcia w folderze `testowowo` w katalogu repozytorium. Możesz wgrać cały folder jednorazowo przez klienta AWS CLI uruchomionego w kontenerze Dockera — nie wymaga to instalacji AWS CLI w Windows ani konta AWS:

```powershell
docker run --rm --mount "type=bind,source=$($PWD.Path),target=/work,readonly" -e AWS_ACCESS_KEY_ID=wildlife -e AWS_SECRET_ACCESS_KEY=wildlife_local -e AWS_DEFAULT_REGION=eu-central-1 amazon/aws-cli:2.42.5 --endpoint-url http://host.docker.internal:9000 s3 cp /work/testowowo/ s3://captures/smoke-tests/ --recursive
```

Domyślne dane powyżej pochodzą z `.env.example`. Po udanym uploadzie, na przykład `testowowo/OIP.webp`, jego `imageKey` to `smoke-tests/OIP.webp`.

## 5. Wygeneruj wiadomości dla zdjęć

W osobnym oknie PowerShell, nadal w katalogu repozytorium, wygeneruj osobny JSON dla każdego pliku WebP:

```powershell
$deploymentId = [guid]::NewGuid().ToString()
$capturedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
Get-ChildItem -LiteralPath .\testowowo -File -Filter *.webp | Sort-Object Name | ForEach-Object {
    $payload = [ordered]@{
        eventId = [guid]::NewGuid().ToString()
        deploymentId = $deploymentId
        capturedAt = $capturedAt
        imageKey = "smoke-tests/$($_.Name)"
    }
    Write-Output "### $($_.Name)"
    Write-Output ($payload | ConvertTo-Json -Compress)
}
```

Każdy JSON ma unikalny `eventId`. W obecnym teście worker sam nie sprawdza `deploymentId`, bo API nie odbiera jeszcze wyników. Po podłączeniu persystencji trzeba będzie użyć ID istniejącego deploymentu.

## 6. Opublikuj wiadomości w RabbitMQ

Otwórz <http://localhost:15672> i zaloguj się danymi `RABBITMQ_USER` oraz `RABBITMQ_PASS` z `.env` (domyślnie `wildlife` / `wildlife_local`). Dla każdego wygenerowanego JSON-a osobno:

1. Wejdź w **Exchanges → `wildlife` → Publish message**.
2. Ustaw routing key `capture.raw`.
3. Wklej pojedynczy JSON w pole payload i kliknij **Publish message**.

Nie wklejaj wielu obiektów JSON jako jednej wiadomości. Worker pobiera je z `captures.raw` i publikuje wyniki do `detections.classified`.

## 7. Sprawdź wyniki

W logach AI zobaczysz wpis `Classified capture ... as ...`. Wyniki możesz też podejrzeć w **Queues → `detections.classified` → Get messages**. Wybierz tryb z `requeue true`, aby po podglądzie wiadomość wróciła do kolejki.

- `IDENTIFIED` — model zwrócił gatunek.
- `UNKNOWN` — model nie wskazał pewnego gatunku; zwierzę może być widoczne, ale rozpoznanie jest zbyt ogólne.
- `NO_ANIMAL` — model nie wykrył zwierzęcia.

API nie konsumuje jeszcze `detections.classified`, więc wyniki nie są zapisywane do PostgreSQL. Aby zatrzymać usługi bez kasowania danych i pobranych wag:

```powershell
docker compose --profile app down
```
