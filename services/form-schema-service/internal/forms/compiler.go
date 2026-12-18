package forms

import shared "teman-dinamis/contracts/form"

// Satu implementasi kanonis menjaga parity penyusun, fixture lama dan intake.
const legacyProfile = "teman-dinamis/1"
const expandedProfile = "teman-dinamis/2"
const layoutProfile = "teman-dinamis/3"

var Compile = shared.Compile
var compileLayout = shared.CompileLayout
var loadSchema = shared.LoadSchema
var ValidateAnswers = shared.ValidateAnswers
