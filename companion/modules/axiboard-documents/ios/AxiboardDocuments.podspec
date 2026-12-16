Pod::Spec.new do |s|
  s.name           = 'AxiboardDocuments'
  s.version        = '1.0.0'
  s.summary        = 'The Markdown files other apps open Axiboard with'
  s.description    = 'Reads and saves the documents the Files app and the share sheet open Axiboard with.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
