{{- define "ultrahack-db.selector" -}}
app.kubernetes.io/name: ultrahack-db
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}
