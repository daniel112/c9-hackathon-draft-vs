#!/bin/sh
# Builds this repo's Docker image and deploys it to Cloud Run as a public site.
#
#   sh scripts/deploy-cloud-run.sh
#   GCP_PROJECT=my-project sh scripts/deploy-cloud-run.sh
#
# Settings (environment): GCP_PROJECT (default: c9-hackathon; needs billing), GCP_REGION (us-central1),
# SERVICE (this repo's name). Extra `docker build` args go after the script name,
# e.g. --build-arg VITE_SOLOQ_URL=https://c9-hackathon-data.web.app/soloq/ (the default; see below)
set -eu
cd "$(dirname "$0")/.."

SERVICE="${SERVICE:-$(basename "$PWD")}"
PROJECT="${GCP_PROJECT:-c9-hackathon}"
REGION="${GCP_REGION:-us-central1}"
REPO=web
# The image is tagged with the release version (package.json) and the build time, e.g. draft-vs:v1.1.0-20261217-113000.
VERSION="$(node -p "require('./package.json').version")"
IMAGE="$REGION-docker.pkg.dev/$PROJECT/$REPO/$SERVICE:v$VERSION-$(date +%Y%m%d-%H%M%S)"

echo "Deploying $SERVICE v$VERSION to Cloud Run in $PROJECT ($REGION)"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com --project "$PROJECT"

gcloud artifacts repositories describe "$REPO" --location "$REGION" --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud artifacts repositories create "$REPO" --repository-format docker --location "$REGION" --project "$PROJECT"
gcloud auth configure-docker "$REGION-docker.pkg.dev" --quiet

# Solo queue stats for lane matchups come from the published data site (npm run publish-soloq); a later
# --build-arg VITE_SOLOQ_URL=... overrides it.
SOLOQ_URL="${VITE_SOLOQ_URL:-https://$PROJECT-data.web.app/soloq/}"
docker build --platform linux/amd64 -t "$IMAGE" --build-arg VITE_SOLOQ_URL="$SOLOQ_URL" "$@" .
docker push "$IMAGE"

# --allow-unauthenticated makes the site public.
gcloud run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" --image "$IMAGE" \
  --port 80 --allow-unauthenticated --memory 256Mi --max-instances 3

echo "Done: $(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(status.url)')"
