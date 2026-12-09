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
image: {{ printf "%s:%s" (required "image.repository is required" .Values.image.repository) (required "image.tag is required" .Values.image.tag) | quote }}
env:
  - name: DATABASE_URL
    valueFrom:
      secretKeyRef:
        name: {{ required "database.secretName is required" .Values.database.secretName | quote }}
        key: DATABASE_URL
{{- end -}}
