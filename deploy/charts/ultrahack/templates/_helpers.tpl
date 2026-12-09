{{- define "ultrahack.selector" -}}
app.kubernetes.io/name: ultrahack
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}

{{- define "ultrahack.imagePullSecrets" -}}
{{- with .Values.image.pullSecret -}}
imagePullSecrets:
  - name: {{ . | quote }}
{{- end -}}
{{- end -}}

{{- define "ultrahack.container" -}}
{{- $tag := .Values.image.tag -}}
{{- if .Chart.AppVersion -}}
{{- $tag = default .Chart.Version $tag -}}
{{- end -}}
image: {{ printf "%s:%s" (required "image.repository is required" .Values.image.repository) (required "image.tag is required" $tag) | quote }}
env:
  - name: DATABASE_URL
    valueFrom:
      secretKeyRef:
        name: {{ required "database.secretName is required" .Values.database.secretName | quote }}
        key: DATABASE_URL
{{- end -}}
