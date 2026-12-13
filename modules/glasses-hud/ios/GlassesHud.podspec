require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

# Meta ships the Wearables Device Access Toolkit as a Swift package of prebuilt XCFrameworks.
# CocoaPods cannot depend on a Swift package, so the two frameworks the HUD uses are fetched once
# from the tagged release into ios/vendor (ignored by git) and vendored from there.
dat_version = '1.1.0'
vendor = File.join(__dir__, 'vendor')
frameworks = %w[MWDATCore MWDATDisplay]
stamp = File.join(vendor, ".version-#{dat_version}")
unless File.exist?(stamp) && frameworks.all? { |name| File.directory?(File.join(vendor, "#{name}.xcframework")) }
  require 'tmpdir'
  require 'fileutils'
  Dir.mktmpdir do |dir|
    checkout = File.join(dir, 'dat')
    ok = system('git', '-c', 'advice.detachedHead=false', 'clone', '--quiet', '--depth', '1', '--branch', dat_version,
                'https://github.com/meta/meta-wearables-dat-ios', checkout)
    raise "GlassesHud: could not download Meta Wearables DAT #{dat_version}" unless ok
    FileUtils.rm_rf(vendor)
    FileUtils.mkdir_p(vendor)
    frameworks.each { |name| FileUtils.cp_r(File.join(checkout, "#{name}.xcframework"), vendor) }
    FileUtils.cp(File.join(checkout, 'LICENSE'), File.join(vendor, 'LICENSE'))
    FileUtils.touch(stamp)
  end
end

Pod::Spec.new do |s|
  s.name           = 'GlassesHud'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = 'UNLICENSED'
  s.author         = 'NutriJournal'
  s.homepage       = 'https://github.com/Jeffpoze/nutrition-journal'
  s.platforms      = { :ios => '17.2' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/Jeffpoze/nutrition-journal.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.vendored_frameworks = frameworks.map { |name| "vendor/#{name}.xcframework" }
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
